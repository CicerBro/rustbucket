use app::actions::account_deletion;
use app::jobs::delete_account::DeleteAccount;
use app::models::{Snippet, StoredFile, User};
use laravel::http::client::Attachment;
use laravel::model::{create, update};
use laravel::testing::prelude::*;
use laravel::{hash, queue, storage};

#[laravel::test]
async fn user_administration_requires_an_administrator_session(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;

    app.get("/admin/users")
        .header("Accept", "application/json")
        .await
        .assert_unauthorized();
    for route in app.routes().iter().filter(|route| route.uri.starts_with("/admin/")) {
        for method in &route.methods {
            let path = route.uri.replace("{id}", &user.id.to_string());
            let request = match method.as_str() {
                "GET" | "HEAD" => continue,
                "POST" => app.post(path),
                "PATCH" => app.patch(path),
                "PUT" => app.put(path),
                "DELETE" => app.delete(path),
                other => panic!("Unhandled admin method {other}"),
            };
            request.acting_as(&user).json(json!({})).await.assert_forbidden();
        }
    }

    app.get(format!("/admin/users/{}", user.id))
        .acting_as(&user)
        .header("Accept", "application/json")
        .await
        .assert_forbidden();

    Ok(())
}

#[laravel::test]
async fn administrator_can_provision_an_account_and_find_it_by_email(app: Application) -> laravel::Result<()> {
    let mut admin = User::factory().create().await?;
    update!(admin { is_admin: true }).await?;

    app.post("/admin/users")
        .acting_as(&admin)
        .json(json!({
            "name": "New User",
            "email": "New.User@Example.com",
            "password": "Long passphrase for tests",
            "quota_bytes": 4096,
            "is_admin": true
        }))
        .await
        .assert_created()
        .assert_json_path("email", "new.user@example.com")
        .assert_json_path("quota_bytes", 4096)
        .assert_json_path("is_admin", false)
        .assert_json_path("is_deleting", false)
        .assert_json_missing_path("password");

    let stored = User::first_where(User::email.eq("new.user@example.com"))
        .await?
        .expect("the account was provisioned");
    assert!(hash::check("Long passphrase for tests", &stored.password).await);

    app.get("/admin/users?search=new.user")
        .acting_as(&admin)
        .header("Accept", "application/json")
        .await
        .assert_ok()
        .assert_json_path("total", 1)
        .assert_json_path("data.0.id", stored.id);

    Ok(())
}

#[laravel::test]
async fn administrator_updates_only_submitted_metadata_and_can_clear_a_quota(app: Application) -> laravel::Result<()> {
    let mut admin = User::factory().create().await?;
    update!(admin { is_admin: true }).await?;
    let mut user = User::factory().create().await?;
    update!(user { quota_bytes: 4096 }).await?;
    let uri = format!("/admin/users/{}", user.id);

    app.patch(&uri)
        .acting_as(&admin)
        .json(json!({"name": "Updated Name", "email": "unrelated@example.com"}))
        .await
        .assert_ok()
        .assert_json_path("name", "Updated Name")
        .assert_json_path("email", &user.email)
        .assert_json_path("quota_bytes", 4096);
    app.patch(&uri)
        .acting_as(&admin)
        .json(json!({"quota_bytes": null}))
        .await
        .assert_ok()
        .assert_json_path("quota_bytes", serde_json::Value::Null);

    let stored = User::find_or_fail(user.id).await?;
    assert_eq!(stored.name, "Updated Name");
    assert_eq!(stored.quota_bytes, None);

    Ok(())
}

#[laravel::test]
async fn administrator_receives_validation_errors_for_invalid_account_details(app: Application) -> laravel::Result<()> {
    let mut admin = User::factory().create().await?;
    update!(admin { is_admin: true }).await?;

    app.post("/admin/users")
        .acting_as(&admin)
        .json(json!({
            "name": "New User",
            "email": admin.email,
            "password": "too short",
            "quota_bytes": -1
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["email", "password", "quota_bytes"]);

    Ok(())
}

#[laravel::test]
async fn administrator_can_delete_a_regular_account_and_its_database_resources(
    app: Application,
) -> laravel::Result<()> {
    let mut admin = User::factory().create().await?;
    update!(admin { is_admin: true }).await?;
    let mut other_admin = User::factory().create().await?;
    update!(other_admin { is_admin: true }).await?;
    let user = User::factory().create().await?;
    let snippet = create!(Snippet {
        user_id: user.id,
        identifier: "delete-with-user",
        title: "Example",
        content: "sample",
    })
    .await?;
    let uri = format!("/admin/users/{}", user.id);

    app.delete(&uri)
        .header("Accept", "application/json")
        .await
        .assert_unauthorized();
    app.delete(&uri).acting_as(&user).await.assert_forbidden();
    for protected in [&admin, &other_admin] {
        app.delete(format!("/admin/users/{}", protected.id))
            .acting_as(&admin)
            .await
            .assert_forbidden();
    }
    app.delete(&uri).acting_as(&admin).await.assert_no_content();
    app.delete(&uri).acting_as(&admin).await.assert_not_found();
    assert!(Snippet::find(snippet.id).await?.is_none());

    Ok(())
}

#[laravel::test]
async fn deleting_an_account_removes_vault_files_and_pending_uploads(app: Application) -> laravel::Result<()> {
    let vault = storage::fake("vault")?;
    let staging = storage::fake("staging")?;
    let mut admin = User::factory().create().await?;
    update!(admin { is_admin: true }).await?;
    let owner = User::factory().create().await?;
    let uri = format!("/admin/users/{}", owner.id);
    let stored = app
        .post("/api/files")
        .acting_as(&owner)
        .attach("file", Attachment::from_data(b"saved file".to_vec(), "saved.txt"))
        .await;
    stored.assert_created();
    let file = StoredFile::find_or_fail(stored.json()["id"].as_u64().unwrap()).await?;
    let path = format!("files/{}", file.storage_key);
    assert!(vault.exists(&path).await?);

    let started = app
        .post("/api/uploads")
        .acting_as(&owner)
        .json(json!({ "name": "pending.txt", "size": 6 }))
        .await;
    started.assert_created();
    let upload = started.json()["id"].as_str().unwrap().to_owned();
    let directory = format!("uploads/{upload}");
    app.put(format!("/api/uploads/{upload}/chunks/0"))
        .acting_as(&owner)
        .attach("file", Attachment::from_data(b"staged".to_vec(), "part"))
        .await
        .assert_no_content();
    assert!(staging.directory_exists(&directory).await?);

    app.delete(&uri).acting_as(&admin).await.assert_no_content();

    vault.assert_missing(&path).await;
    assert!(!staging.directory_exists(&directory).await?);
    app.assert_database_count("stored_files", 0).await;
    app.assert_database_count("upload_sessions", 0).await;
    app.assert_database_count("upload_chunks", 0).await;
    assert!(User::find(owner.id).await?.is_none());

    Ok(())
}

#[laravel::test]
async fn an_interrupted_account_deletion_blocks_new_uploads_and_can_be_retried(
    app: Application,
) -> laravel::Result<()> {
    let _vault = storage::fake("vault")?;
    let mut admin = User::factory().create().await?;
    update!(admin { is_admin: true }).await?;
    let mut owner = User::factory().create().await?;
    update!(owner { is_deleting: true }).await?;

    app.post("/api/files")
        .acting_as(&owner)
        .header("Accept", "application/json")
        .attach("file", Attachment::from_data(b"new file".to_vec(), "new.txt"))
        .await
        .assert_status(409);
    app.post("/api/uploads")
        .acting_as(&owner)
        .json(json!({ "name": "pending.txt", "size": 6 }))
        .await
        .assert_status(409);

    app.delete(format!("/admin/users/{}", owner.id))
        .acting_as(&admin)
        .await
        .assert_no_content();
    assert!(User::find(owner.id).await?.is_none());

    Ok(())
}

#[laravel::test]
async fn a_large_account_deletion_is_queued_and_recovers_after_a_worker_failure(
    app: Application,
) -> laravel::Result<()> {
    let vault = storage::fake("vault")?;
    let queue = queue::fake();
    let mut admin = User::factory().create().await?;
    update!(admin { is_admin: true }).await?;
    let owner = User::factory().create().await?;
    let uri = format!("/admin/users/{}", owner.id);

    for number in 0..34 {
        let key = format!("account-file-{number}");
        create!(StoredFile {
            user_id: owner.id,
            identifier: &key,
            storage_key: &key,
            name: "example.txt",
            mime_type: "text/plain",
            size: 8_u64,
            is_public: false,
        })
        .await?;
        vault.put(&format!("files/{key}"), "contents").await?;
    }
    let blocked_thumbnail = "thumbnails/account-file-32.webp";
    vault.make_directory(blocked_thumbnail).await?;

    app.delete(&uri)
        .acting_as(&admin)
        .await
        .assert_status(202)
        .assert_json_path("is_deleting", true);
    queue.assert_pushed_where::<DeleteAccount>(|job| job.user_id == owner.id && job.connection() == "database");
    app.assert_database_count("stored_files", 34).await;
    app.get(format!("/admin/users?search={}", owner.email))
        .acting_as(&admin)
        .header("Accept", "application/json")
        .await
        .assert_ok()
        .assert_json_path("data.0.is_deleting", true)
        .assert_json_missing_path("data.0.password")
        .assert_json_missing_path("data.0.deletion_retry_at");

    app.patch(&uri)
        .acting_as(&admin)
        .json(json!({ "name": "Unexpected change", "quota_bytes": 2048 }))
        .await
        .assert_status(409);
    let pending = User::find_or_fail(owner.id).await?;
    assert_eq!(pending.name, owner.name);
    assert_eq!(pending.quota_bytes, owner.quota_bytes);

    DeleteAccount { user_id: owner.id }.handle().await?;
    queue.assert_pushed_times::<DeleteAccount>(2);
    app.assert_database_count("stored_files", 2).await;
    assert!(DeleteAccount { user_id: owner.id }.handle().await.is_err());
    let interrupted = User::find_or_fail(owner.id).await?;
    assert!(interrupted.is_deleting);
    assert_eq!(interrupted.deletion_attempts, 1);
    vault.assert_exists("files/account-file-32").await;

    vault.delete_directory(blocked_thumbnail).await?;
    app.travel(1.minutes());
    account_deletion::reconcile().await?;
    account_deletion::reconcile().await?;
    DeleteAccount { user_id: owner.id }.handle().await?;

    app.assert_model_missing(&owner).await;
    app.assert_database_count("stored_files", 0).await;
    for number in 0..34 {
        vault.assert_missing(&format!("files/account-file-{number}")).await;
    }
    vault.assert_missing(blocked_thumbnail).await;

    Ok(())
}
