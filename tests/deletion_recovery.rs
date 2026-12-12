use app::actions::account_deletion;
use app::models::{QuarantinedUpload, StoredFile, User};
use laravel::model::{create, update};
use laravel::storage;
use laravel::testing::prelude::*;

#[laravel::test]
async fn scheduled_deletion_retries_a_failed_file_after_the_dialog_is_closed(app: Application) -> laravel::Result<()> {
    let vault = storage::fake("vault")?;
    let owner = User::factory().create().await?;
    let blocked = file(&owner, "blocked").await?;
    let available = file(&owner, "available").await?;
    let later = file(&owner, "later").await?;
    for file in [&blocked, &available, &later] {
        vault.put(&format!("files/{}", file.storage_key), "contents").await?;
        vault
            .put(&format!("thumbnails/{}.webp", file.storage_key), "image")
            .await?;
    }

    vault.delete("thumbnails/blocked.webp").await?;
    vault.make_directory("thumbnails/blocked.webp").await?;
    app.delete("/library/files")
        .acting_as(&owner)
        .json(json!({ "ids": [blocked.id, available.id] }))
        .await
        .assert_ok()
        .assert_json_path("remaining_ids", json!([blocked.id, available.id]));
    let started_at = StoredFile::find_or_fail(blocked.id).await?.deletion_started_at;
    assert!(started_at.is_some());
    app.get("/dashboard")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_inertia()
        .equals("stats.storage_bytes", 24)
        .equals("stats.files", 2)
        .equals("stats.pending_deletions", 1);

    let mut later = later;
    update!(later { is_deleting: true }).await?;
    account_deletion::reconcile().await?;
    app.assert_model_missing(&later).await;
    vault.assert_missing("files/later").await;
    vault.assert_missing("thumbnails/later.webp").await;

    let pending = StoredFile::find_or_fail(blocked.id).await?;
    assert_eq!(pending.deletion_attempts, 1);
    assert_eq!(pending.deletion_started_at, started_at);
    vault.delete_directory("thumbnails/blocked.webp").await?;
    vault.put("thumbnails/blocked.webp", "restored image").await?;
    account_deletion::reconcile().await?;
    app.assert_model_exists(&blocked).await;

    app.travel(1.minutes());
    account_deletion::reconcile().await?;
    account_deletion::reconcile().await?;
    app.assert_model_missing(&blocked).await;
    app.assert_model_exists(&available).await;
    vault.assert_missing("files/blocked").await;
    vault.assert_missing("thumbnails/blocked.webp").await;
    vault.assert_exists("files/available").await;
    vault.assert_exists("thumbnails/available.webp").await;
    app.get("/dashboard")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_inertia()
        .equals("stats.storage_bytes", 8)
        .equals("stats.files", 1);

    Ok(())
}

#[laravel::test]
async fn scheduled_deletion_resumes_a_failed_quarantine_rejection(app: Application) -> laravel::Result<()> {
    let vault = storage::fake("vault")?;
    let mut admin = User::factory().create().await?;
    update!(admin { is_admin: true }).await?;
    let upload = create!(QuarantinedUpload {
        storage_key: "rejected-guest-upload",
        name: "example.txt",
        mime_type: "text/plain",
        size: 8_u64,
    })
    .await?;
    let path = "files/rejected-guest-upload";
    vault.make_directory(path).await?;
    app.delete(format!("/admin/quarantine/{}", upload.id))
        .acting_as(&admin)
        .await
        .assert_status(500);
    assert!(QuarantinedUpload::find_or_fail(upload.id).await?.is_rejecting);

    vault.delete_directory(path).await?;
    vault.put(path, "contents").await?;
    account_deletion::reconcile().await?;
    account_deletion::reconcile().await?;
    app.assert_model_missing(&upload).await;
    vault.assert_missing(path).await;

    Ok(())
}

async fn file(owner: &User, key: &str) -> laravel::Result<StoredFile> {
    create!(StoredFile {
        user_id: owner.id,
        identifier: key,
        storage_key: key,
        name: "example.txt",
        mime_type: "text/plain",
        size: 8_u64,
        is_public: false,
    })
    .await
}

#[laravel::test]
async fn large_selections_are_checked_in_full_then_removed_by_the_scheduler(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let vault = storage::fake("vault")?;
    let mut ids = Vec::new();
    for index in 0..11 {
        let key = format!("batch-{index}");
        vault.put(&format!("files/{key}"), "contents").await?;
        ids.push(file(&owner, &key).await?.id);
    }
    let mut invalid = ids.clone();
    invalid.push(ids[10] + 1);
    app.delete("/library/files")
        .acting_as(&owner)
        .json(json!({ "ids": invalid }))
        .await
        .assert_not_found();
    app.get("/library/files")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("total", 11);

    app.delete("/library/files")
        .acting_as(&owner)
        .json(json!({ "ids": ids }))
        .await
        .assert_no_content();
    app.get("/library/files")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("total", 0);
    vault.assert_exists("files/batch-0").await;
    account_deletion::reconcile().await?;
    vault.assert_missing("files/batch-0").await;
    assert_eq!(StoredFile::query().count().await?, 0);
    Ok(())
}
