use app::actions::chunk_uploads;
use app::models::{QuarantinedUpload, StoredFile, UploadRequest, UploadSession, User};
use laravel::http::client::Attachment;
use laravel::model::update;
use laravel::storage;
use laravel::testing::prelude::*;

const REQUESTS: &str = "/dashboard/upload-requests";
const QUARANTINE: &str = "/library/quarantine";

#[laravel::test(app = signed_links_app)]
async fn upload_requests_expire_and_can_only_be_managed_by_their_owner(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;

    app.get(REQUESTS).await.assert_redirect();
    app.post(REQUESTS).json(json!({})).await.assert_unauthorized();
    app.post(REQUESTS)
        .acting_as(&owner)
        .json(json!({ "lifetime_days": 0, "max_files": 0, "max_total_mib": 0 }))
        .await
        .assert_invalid(&["lifetime_days", "max_files", "max_total_mib"]);

    let url = create_link(&app, &owner, json!({})).await;
    let link = UploadRequest::query().first_or_fail().await?;
    assert!(link.expires_at > laravel::now().plus(6.days()).timestamp());
    assert!(link.expires_at <= laravel::now().plus(7.days()).timestamp());
    assert_eq!(link.max_files, None);
    assert_eq!(link.max_bytes, None);
    assert_eq!(link.name, None);
    app.get("/dashboard/quarantine")
        .acting_as(&owner)
        .await
        .assert_redirect_to(REQUESTS);
    app.get(REQUESTS)
        .acting_as(&other)
        .await
        .assert_inertia()
        .component("UploadRequests")
        .has_count("links", 0);
    app.delete(format!("{REQUESTS}/{}", link.id))
        .acting_as(&other)
        .await
        .assert_not_found();
    let update_path = format!("{REQUESTS}/{}", link.id);
    app.patch(&update_path)
        .acting_as(&other)
        .json(json!({ "name": "Someone else’s link" }))
        .await
        .assert_not_found();
    app.patch(&update_path)
        .acting_as(&owner)
        .json(json!({ "name": "Project files" }))
        .await
        .assert_redirect_to(REQUESTS);
    app.get(REQUESTS)
        .acting_as(&owner)
        .await
        .assert_inertia()
        .equals("links.0.name", "Project files")
        .equals("links.0.url", &url);

    app.get(url.split_once('?').unwrap().0).await.assert_forbidden();
    app.get(format!("{url}0")).await.assert_forbidden();
    app.get(&url)
        .await
        .assert_ok()
        .assert_header("cache-control", "private, no-store")
        .assert_header("referrer-policy", "no-referrer")
        .assert_inertia()
        .component("RequestedUpload")
        .equals("available", true);
    app.post(&url)
        .header("Sec-Fetch-Site", "cross-site")
        .json(json!({ "name": "file.txt", "size": 1 }))
        .await
        .assert_forbidden()
        .assert_header("X-CSRF-Error", "token-mismatch");

    app.travel(169.hours());
    app.get(&url).await.assert_forbidden();
    app.post(&url)
        .json(json!({ "name": "old.txt", "size": 1 }))
        .await
        .assert_forbidden();
    Ok(())
}

#[laravel::test(app = signed_links_app)]
async fn reactivation_restores_the_original_link_for_the_chosen_lifetime(app: Application) -> laravel::Result<()> {
    let _vault = storage::fake("vault")?;
    let _staging = storage::fake("staging")?;
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let created_at = laravel::now();
    let url = create_link(&app, &owner, json!({ "lifetime_days": 1, "max_files": 2 })).await;
    let link = UploadRequest::query().first_or_fail().await?;
    let path = format!("{REQUESTS}/{}", link.id);
    let activation = format!("{path}/activation");

    let first = start(&app, &url, 4).await;
    app.put(&url)
        .form([("id", first.as_str()), ("index", "0")])
        .attach("file", Attachment::from_data("data", "first.bin"))
        .await
        .assert_no_content();
    app.patch(&url).json(json!({ "id": first })).await.assert_no_content();
    let interrupted = start(&app, &url, 4).await;

    app.delete(&path).acting_as(&owner).await.assert_no_content();
    app.get(&url)
        .await
        .assert_status(410)
        .assert_header("cache-control", "private, no-store");
    app.travel_to(created_at.plus(2.days()));
    app.get(&url).await.assert_forbidden();
    app.post(&activation)
        .acting_as(&other)
        .json(json!({ "lifetime_days": 3 }))
        .await
        .assert_not_found();
    app.post(&activation)
        .acting_as(&owner)
        .json(json!({ "lifetime_days": 0 }))
        .await
        .assert_invalid(&["lifetime_days"]);
    app.post(&activation)
        .acting_as(&owner)
        .json(json!({ "lifetime_days": 3 }))
        .await
        .assert_redirect_to(REQUESTS);
    app.get(REQUESTS)
        .acting_as(&owner)
        .await
        .assert_inertia()
        .equals("links.0.url", &url)
        .equals("links.0.received_files", 1)
        .equals("links.0.max_files", 2);

    app.get(&url).await.assert_ok();
    app.get(format!("{url}0")).await.assert_forbidden();
    app.patch(&url)
        .json(json!({ "id": interrupted }))
        .await
        .assert_not_found();
    let fresh = start(&app, &url, 4).await;
    app.delete(&url).json(json!({ "id": fresh })).await.assert_no_content();

    app.travel_to(created_at.plus(6.days()));
    app.get(&url).await.assert_forbidden();
    app.post(&url)
        .json(json!({ "name": "too late.bin", "size": 1 }))
        .await
        .assert_forbidden();
    Ok(())
}

#[laravel::test(app = signed_links_app)]
async fn a_request_streams_multiple_chunks_into_the_recipients_private_quarantine(
    app: Application,
) -> laravel::Result<()> {
    let staging = storage::fake("staging")?;
    let vault = storage::fake("vault")?;
    let owner = User::factory().create().await?;
    let guest = User::factory().create().await?;
    let mut admin = User::factory().create().await?;
    update!(admin { is_admin: true }).await?;
    let url = create_link(
        &app,
        &owner,
        json!({ "name": "Design handoff", "lifetime_days": 3, "max_files": 1 }),
    )
    .await;
    app.get(REQUESTS)
        .acting_as(&owner)
        .await
        .assert_inertia()
        .equals("links.0.name", "Design handoff");
    let guest_page = app.get(&url).await;
    guest_page.assert_ok();
    assert!(!guest_page.text().contains("Design handoff"));
    let other_link = create_link(&app, &owner, json!({})).await;

    let first = vec![b'a'; 4 * 1024 * 1024];
    let last = b"tail";
    let size = (first.len() + last.len()) as u64;
    let id = start(&app, &url, size).await;
    app.post(&url)
        .json(json!({ "name": "another.txt", "size": 1 }))
        .await
        .assert_status(409);
    app.get(format!("/library/uploads/{id}"))
        .acting_as(&owner)
        .await
        .assert_not_found();
    app.patch(&other_link)
        .json(json!({ "id": id }))
        .await
        .assert_not_found();
    app.patch(&url).json(json!({ "id": id })).await.assert_status(409);

    for (index, bytes) in [first.as_slice(), last].into_iter().enumerate() {
        app.put(&url)
            .form([("id", id.clone()), ("index", index.to_string())])
            .attach("file", Attachment::from_data(bytes.to_vec(), "archive.bin"))
            .await
            .assert_no_content();
    }

    for _ in 0..2 {
        app.patch(&url).json(json!({ "id": id })).await.assert_no_content();
    }
    let upload = QuarantinedUpload::query().first_or_fail().await?;
    assert_eq!(upload.user_id, Some(owner.id));
    assert_eq!(StoredFile::query().count().await?, 0);
    assert!(!staging.directory_exists(&format!("uploads/{id}")).await?);
    vault
        .assert_contents(
            &format!("files/{}", upload.storage_key),
            [first.as_slice(), last].concat(),
        )
        .await;

    app.get(&url)
        .await
        .assert_inertia()
        .equals("available", false)
        .missing("files");
    app.get(format!("{QUARANTINE}/items"))
        .header("Accept", "application/json")
        .await
        .assert_unauthorized();
    app.get(format!("{QUARANTINE}/items"))
        .acting_as(&guest)
        .await
        .assert_json_count_at("data", 0);
    app.get("/admin/quarantine/items")
        .acting_as(&admin)
        .await
        .assert_json_count_at("data", 0);

    let quarantine = format!("{QUARANTINE}/{}", upload.id);
    let download = format!("{quarantine}/download");
    let approval = format!("{quarantine}/approval");
    app.get(&download).acting_as(&guest).await.assert_not_found();
    app.delete(&quarantine).acting_as(&guest).await.assert_not_found();
    app.post(&approval).acting_as(&guest).await.assert_not_found();
    app.get(&download)
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_download("archive.bin");
    app.post(&approval)
        .acting_as(&owner)
        .await
        .assert_created()
        .assert_json_path("user_id", owner.id)
        .assert_json_path("is_public", false);

    app.post(&url)
        .json(json!({ "name": "another.txt", "size": 1 }))
        .await
        .assert_status(409);
    assert_eq!(QuarantinedUpload::query().count().await?, 0);
    let link = UploadRequest::query()
        .filter(UploadRequest::max_files.eq(1))
        .first_or_fail()
        .await?;
    assert_eq!(link.received_files, 1);
    assert_eq!(link.received_bytes, size);
    Ok(())
}

#[laravel::test(app = signed_links_app)]
async fn byte_limits_include_active_reservations_and_revocation_expires_them(app: Application) -> laravel::Result<()> {
    let _vault = storage::fake("vault")?;
    let staging = storage::fake("staging")?;
    let owner = User::factory().create().await?;
    let url = create_link(&app, &owner, json!({ "max_total_mib": 1 })).await;
    let mib = 1024 * 1024;
    app.get(&url)
        .await
        .assert_inertia()
        .equals("max_file_bytes", 64 * 1024 * 1024 * 1024_u64)
        .equals("remaining_bytes", mib);
    for remaining in [mib / 2, 0] {
        let id = start(&app, &url, mib / 2).await;
        app.put(&url)
            .form([("id", id.clone()), ("index", "0".into())])
            .attach(
                "file",
                Attachment::from_data(vec![b'a'; mib as usize / 2], "archive.bin"),
            )
            .await
            .assert_no_content();
        app.patch(&url).json(json!({ "id": id })).await.assert_no_content();
        app.get(&url)
            .await
            .assert_inertia()
            .equals("remaining_bytes", remaining);
        app.post(&url)
            .json(json!({ "name": "another.txt", "size": remaining + 1 }))
            .await
            .assert_status(409);
    }
    app.get(&url).await.assert_inertia().equals("available", false);
    app.post(&url)
        .json(json!({ "name": "another.txt", "size": 1 }))
        .await
        .assert_status(409);

    let url = create_link(&app, &owner, json!({ "max_total_mib": 1 })).await;
    let id = start(&app, &url, mib).await;
    app.post(&url)
        .json(json!({ "name": "another.txt", "size": 1 }))
        .await
        .assert_status(409);

    app.delete(&url).json(json!({ "id": id })).await.assert_no_content();
    let id = start(&app, &url, mib).await;
    app.put(&url)
        .form([("id", id.clone()), ("index", "0".into())])
        .attach("file", Attachment::from_data(vec![b'a'; mib as usize], "archive.bin"))
        .await
        .assert_no_content();

    let link = UploadRequest::query()
        .order_by(UploadRequest::id.desc())
        .first_or_fail()
        .await?;
    app.delete(format!("{REQUESTS}/{}", link.id))
        .acting_as(&owner)
        .await
        .assert_no_content();
    app.get(&url).await.assert_status(410);
    app.patch(&url).json(json!({ "id": id })).await.assert_status(410);
    chunk_uploads::prune().await?;
    assert!(!staging.directory_exists(&format!("uploads/{id}")).await?);
    assert_eq!(
        UploadSession::query()
            .filter(UploadSession::identifier.eq(id))
            .count()
            .await?,
        0
    );
    assert_eq!(QuarantinedUpload::query().count().await?, 2);
    Ok(())
}

#[laravel::test(app = signed_links_app)]
async fn a_guest_can_start_a_file_of_tens_of_gibibytes(app: Application) -> laravel::Result<()> {
    let mut owner = User::factory().create().await?;
    let url = create_link(&app, &owner, json!({})).await;
    let size = 40 * 1024 * 1024 * 1024;

    update!(owner {
        quota_bytes: size as i64 - 1
    })
    .await?;
    app.post(&url)
        .json(json!({ "name": "large.tar", "size": size }))
        .await
        .assert_invalid(&["file"]);

    update!(owner {
        quota_bytes: size as i64
    })
    .await?;
    start(&app, &url, size).await;
    assert_eq!(UploadSession::query().first_or_fail().await?.size, size);
    Ok(())
}

#[laravel::test(app = signed_links_app)]
async fn signed_and_owner_uploads_keep_their_final_quota_through_completion_and_approval(
    app: Application,
) -> laravel::Result<()> {
    let _vault = storage::fake("vault")?;
    let _staging = storage::fake("staging")?;
    let mut owner = User::factory().create().await?;
    update!(owner { quota_bytes: 10 }).await?;
    let url = create_link(&app, &owner, json!({})).await;
    let first = start_owner_upload(&app, &owner, 3).await;
    let second = start_owner_upload(&app, &owner, 2).await;
    let signed = start(&app, &url, 5).await;

    app.post(&url)
        .json(json!({ "name": "extra.bin", "size": 1 }))
        .await
        .assert_invalid(&["file"]);
    app.post("/api/uploads")
        .acting_as(&owner)
        .json(json!({ "name": "extra.bin", "size": 1 }))
        .await
        .assert_invalid(&["file"]);

    app.put(&url)
        .form([("id", signed.as_str()), ("index", "0")])
        .attach("file", Attachment::from_data("guest", "part"))
        .await
        .assert_no_content();
    app.put(format!("/api/uploads/{first}/chunks/0"))
        .acting_as(&owner)
        .attach("file", Attachment::from_data("one", "part"))
        .await
        .assert_no_content();

    let completion = format!("/api/uploads/{first}/completion");
    update!(owner { quota_bytes: 9 }).await?;
    app.patch(&url)
        .json(json!({ "id": signed }))
        .await
        .assert_invalid(&["file"]);
    app.post(&completion)
        .acting_as(&owner)
        .header("accept", "application/json")
        .await
        .assert_invalid(&["file"]);
    app.assert_database_count("stored_files", 0).await;
    app.assert_database_count("quarantined_uploads", 0).await;

    update!(owner { quota_bytes: 10 }).await?;
    app.patch(&url).json(json!({ "id": signed })).await.assert_no_content();
    let pending = QuarantinedUpload::query().first_or_fail().await?;
    let approval = format!("{QUARANTINE}/{}/approval", pending.id);
    app.post(&completion).acting_as(&owner).await.assert_ok();
    app.post("/api/uploads")
        .acting_as(&owner)
        .json(json!({ "name": "extra.bin", "size": 1 }))
        .await
        .assert_invalid(&["file"]);

    update!(owner { quota_bytes: 9 }).await?;
    app.post(&approval)
        .acting_as(&owner)
        .header("accept", "application/json")
        .await
        .assert_invalid(&["file"]);
    update!(owner { quota_bytes: 10 }).await?;
    app.post(&approval).acting_as(&owner).await.assert_created();
    app.assert_database_count("stored_files", 2).await;
    app.assert_database_count("quarantined_uploads", 0).await;

    app.delete(format!("/api/uploads/{second}"))
        .acting_as(&owner)
        .await
        .assert_no_content();
    start_owner_upload(&app, &owner, 2).await;
    Ok(())
}

#[laravel::test(app = limited_staging_app)]
async fn owners_with_unlimited_final_quota_share_staging_capacity_with_their_signed_links(
    app: Application,
) -> laravel::Result<()> {
    let _vault = storage::fake("vault")?;
    let _staging = storage::fake("staging")?;
    let owner = User::factory().create().await?;
    let another_owner = User::factory().create().await?;
    let url = create_link(&app, &owner, json!({})).await;
    let owned = start_owner_upload(&app, &owner, 4).await;
    start(&app, &url, 5).await;

    app.post(&url)
        .json(json!({ "name": "extra.bin", "size": 1 }))
        .await
        .assert_invalid(&["file"]);
    app.post("/api/uploads")
        .acting_as(&owner)
        .json(json!({ "name": "extra.bin", "size": 1 }))
        .await
        .assert_invalid(&["file"]);
    start_owner_upload(&app, &another_owner, 9).await;

    app.put(format!("/api/uploads/{owned}/chunks/0"))
        .acting_as(&owner)
        .attach("file", Attachment::from_data("data", "part"))
        .await
        .assert_no_content();
    app.post(format!("/api/uploads/{owned}/completion"))
        .acting_as(&owner)
        .await
        .assert_ok();
    start_owner_upload(&app, &owner, 4).await;

    app.travel(25.hours());
    app.post(&url)
        .json(json!({ "name": "extra.bin", "size": 1 }))
        .await
        .assert_invalid(&["file"]);
    chunk_uploads::prune().await?;
    start(&app, &url, 9).await;
    Ok(())
}

#[laravel::test(app = signed_links_app)]
async fn signed_links_are_unavailable_while_the_owner_is_being_deleted(app: Application) -> laravel::Result<()> {
    let mut owner = User::factory().create().await?;
    let url = create_link(&app, &owner, json!({})).await;
    let id = start(&app, &url, 4).await;
    update!(owner { is_deleting: true }).await?;

    app.get(&url).await.assert_not_found();
    app.post(&url)
        .json(json!({ "name": "extra.bin", "size": 1 }))
        .await
        .assert_not_found();
    app.patch(&url).json(json!({ "id": id })).await.assert_not_found();
    app.assert_database_count("upload_sessions", 1).await;
    Ok(())
}

#[laravel::test(app = signed_links_app)]
async fn deleting_the_link_owner_removes_received_files_and_staged_chunks(app: Application) -> laravel::Result<()> {
    let vault = storage::fake("vault")?;
    let staging = storage::fake("staging")?;
    let owner = User::factory().create().await?;
    let mut admin = User::factory().create().await?;
    update!(admin { is_admin: true }).await?;
    let url = create_link(&app, &owner, json!({})).await;

    let accepted = start(&app, &url, 4).await;
    let incomplete = start(&app, &url, 4).await;
    for id in [&accepted, &incomplete] {
        app.put(&url)
            .form([("id", id.as_str()), ("index", "0")])
            .attach("file", Attachment::from_data("data", "archive.bin"))
            .await
            .assert_no_content();
    }
    app.patch(&url)
        .json(json!({ "id": accepted }))
        .await
        .assert_no_content();
    vault.assert_exists(&format!("files/{accepted}")).await;
    assert!(staging.directory_exists(&format!("uploads/{incomplete}")).await?);

    app.delete(format!("/admin/users/{}", owner.id))
        .acting_as(&admin)
        .await
        .assert_no_content();
    vault.assert_missing(&format!("files/{accepted}")).await;
    assert!(!staging.directory_exists(&format!("uploads/{incomplete}")).await?);
    app.get(&url).await.assert_not_found();
    app.assert_database_count("upload_sessions", 0).await;
    app.assert_database_count("quarantined_uploads", 0).await;
    Ok(())
}

async fn create_link(app: &Application, owner: &User, input: serde_json::Value) -> String {
    app.post(REQUESTS)
        .acting_as(owner)
        .json(input)
        .await
        .assert_redirect_to(REQUESTS);
    let response = app.get(REQUESTS).acting_as(owner).await;
    let page = response.assert_ok().assert_inertia();
    page.missing("links.0.token");
    page.prop("links.0.url")
        .and_then(serde_json::Value::as_str)
        .unwrap()
        .to_owned()
}

async fn start(app: &Application, url: &str, size: u64) -> String {
    let response = app.post(url).json(json!({ "name": "archive.bin", "size": size })).await;
    response
        .assert_created()
        .assert_json_missing_path("url")
        .assert_json_missing_path("name");
    response.json()["id"].as_str().unwrap().to_owned()
}

async fn start_owner_upload(app: &Application, owner: &User, size: u64) -> String {
    let response = app
        .post("/api/uploads")
        .acting_as(owner)
        .json(json!({ "name": "owner.bin", "size": size }))
        .await;
    response.assert_created().json()["id"].as_str().unwrap().to_owned()
}

fn signed_links_app() -> Application {
    app::testing::configure()
        .with_env("APP_KEY", "base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=")
        .with_env("VAULT_UPLOAD_REQUEST_MAX_FILE_BYTES", "68719476736")
        .create()
}

fn limited_staging_app() -> Application {
    app::testing::configure()
        .with_env("APP_KEY", "base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=")
        .with_env("VAULT_DEFAULT_QUOTA_BYTES", "")
        .with_env("VAULT_MAX_STAGING_BYTES_PER_OWNER", "9")
        .create()
}
