use app::models::{InstanceSetting, QuarantinedUpload, StoredFile, User};
use laravel::http::client::Attachment;
use laravel::model::update;
use laravel::storage;
use laravel::testing::prelude::*;

#[laravel::test]
async fn anonymous_files_require_opt_in_and_csrf_protection(app: Application) -> laravel::Result<()> {
    let _vault = storage::fake("vault")?;

    app.post("/uploads/guest")
        .attach("file", Attachment::from_data("guest content", "note.txt"))
        .await
        .assert_not_found();

    let mut settings = InstanceSetting::find_or_fail(InstanceSetting::ID).await?;
    update!(settings {
        guest_uploads_enabled: true
    })
    .await?;
    app.post("/uploads/guest")
        .header("Sec-Fetch-Site", "cross-site")
        .attach("file", Attachment::from_data("unwanted content", "note.txt"))
        .await
        .assert_forbidden()
        .assert_header("X-CSRF-Error", "token-mismatch");
    assert_eq!(QuarantinedUpload::query().count().await?, 0);

    Ok(())
}

#[laravel::test]
async fn an_administrator_can_find_and_approve_a_private_guest_file(app: Application) -> laravel::Result<()> {
    let vault = storage::fake("vault")?;
    let mut settings = InstanceSetting::find_or_fail(InstanceSetting::ID).await?;
    update!(settings {
        guest_uploads_enabled: true
    })
    .await?;
    let mut admin = User::factory().create().await?;
    update!(admin { is_admin: true }).await?;
    let user = User::factory().create().await?;

    let content = "<script>alert(1)</script>";
    app.post("/uploads/guest")
        .attach(
            "file",
            Attachment::from_data(content, "project-notes.txt").mime("image/png"),
        )
        .await
        .assert_created()
        .assert_json_path("status", "pending")
        .assert_json_missing_path("id")
        .assert_json_missing_path("url");
    let pending = QuarantinedUpload::query().first_or_fail().await?;
    assert_eq!(StoredFile::query().count().await?, 0);
    let storage_path = format!("files/{}", pending.storage_key);
    vault.assert_contents(&storage_path, content).await;
    app.get(format!("/f/{}", pending.storage_key)).await.assert_not_found();
    app.get("/admin/quarantine/items")
        .header("Accept", "application/json")
        .await
        .assert_unauthorized();
    app.get("/admin/quarantine/items")
        .acting_as(&user)
        .header("Accept", "application/json")
        .await
        .assert_forbidden();
    app.get("/admin/quarantine/items?category=docs&q=notes")
        .acting_as(&admin)
        .header("Accept", "application/json")
        .await
        .assert_ok()
        .assert_json_count_at("data", 1)
        .assert_json_path("data.0.mime_type", "text/html")
        .assert_json_missing_path("data.0.storage_key");
    app.get("/admin/quarantine/items?category=images")
        .acting_as(&admin)
        .header("Accept", "application/json")
        .await
        .assert_json_count_at("data", 0);
    app.get("/admin/quarantine/items?q=missing")
        .acting_as(&admin)
        .header("Accept", "application/json")
        .await
        .assert_json_count_at("data", 0);

    let download = format!("/admin/quarantine/{}/download", pending.id);
    app.get(&download).acting_as(&user).await.assert_forbidden();
    app.get(&download)
        .acting_as(&admin)
        .await
        .assert_ok()
        .assert_download("project-notes.txt")
        .assert_header("cache-control", "private, no-store")
        .assert_header("content-type", "application/octet-stream");

    let approval = format!("/admin/quarantine/{}/approval", pending.id);
    app.post(&approval)
        .acting_as(&user)
        .header("Accept", "application/json")
        .await
        .assert_forbidden();
    app.post(&approval)
        .acting_as(&admin)
        .header("Accept", "application/json")
        .await
        .assert_created()
        .assert_json_path("user_id", admin.id)
        .assert_json_path("url", json!(null));
    app.get(&download).acting_as(&admin).await.assert_not_found();
    app.post(&approval)
        .acting_as(&admin)
        .header("Accept", "application/json")
        .await
        .assert_not_found();
    let approved = StoredFile::query().first_or_fail().await?;
    assert_eq!(approved.storage_key, pending.storage_key);
    assert_eq!(QuarantinedUpload::query().count().await?, 0);
    app.get(format!("/f/{}", approved.identifier)).await.assert_not_found();
    let download = app
        .get(format!("/library/files/{}/download", approved.id))
        .acting_as(&admin)
        .await;
    download
        .assert_ok()
        .assert_header_contains("Content-Disposition", "attachment")
        .assert_header("X-Content-Type-Options", "nosniff");
    assert_eq!(download.text(), content);

    Ok(())
}

#[laravel::test]
async fn a_failed_approval_keeps_the_file_available_for_rejection(app: Application) -> laravel::Result<()> {
    let vault = storage::fake("vault")?;
    let mut settings = InstanceSetting::find_or_fail(InstanceSetting::ID).await?;
    update!(settings {
        guest_uploads_enabled: true
    })
    .await?;
    let mut admin = User::factory().create().await?;
    update!(admin {
        is_admin: true,
        quota_bytes: Some(1i64)
    })
    .await?;

    app.post("/uploads/guest")
        .attach("file", Attachment::from_data("guest content", "note.txt"))
        .await
        .assert_created();
    let pending = QuarantinedUpload::query().first_or_fail().await?;
    let storage_path = format!("files/{}", pending.storage_key);
    let path = format!("/admin/quarantine/{}", pending.id);

    app.post(format!("{path}/approval"))
        .acting_as(&admin)
        .header("Accept", "application/json")
        .await
        .assert_invalid(&["file"]);
    assert_eq!(QuarantinedUpload::query().count().await?, 1);
    vault.assert_contents(&storage_path, "guest content").await;

    app.delete(&path).acting_as(&admin).await.assert_no_content();
    vault.assert_missing(&storage_path).await;
    assert_eq!(QuarantinedUpload::query().count().await?, 0);
    assert_eq!(StoredFile::query().count().await?, 0);

    Ok(())
}

#[laravel::test]
async fn anonymous_uploads_have_smaller_size_and_rate_limits(app: Application) -> laravel::Result<()> {
    let _vault = storage::fake("vault")?;
    let mut settings = InstanceSetting::find_or_fail(InstanceSetting::ID).await?;
    update!(settings {
        guest_uploads_enabled: true
    })
    .await?;

    app.post("/uploads/guest")
        .header("Accept", "application/json")
        .attach("file", Attachment::from_data(vec![0; 16 * 1024 * 1024 + 1], "big.bin"))
        .await
        .assert_invalid(&["file"]);

    for _ in 0..4 {
        app.post("/uploads/guest")
            .attach("file", Attachment::from_data("guest content", "note.txt"))
            .await
            .assert_created();
    }

    app.post("/uploads/guest")
        .attach("file", Attachment::from_data("guest content", "note.txt"))
        .await
        .assert_status(429);
    assert_eq!(QuarantinedUpload::query().count().await?, 4);

    Ok(())
}
