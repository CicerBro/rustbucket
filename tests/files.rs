use app::models::{Folder, StoredFile, User};
use laravel::http::client::Attachment;
use laravel::model::{create, update};
use laravel::storage;
use laravel::stream::TryStreamExt;
use laravel::testing::prelude::*;

#[laravel::test]
async fn uploads_stream_from_the_vault_and_can_be_deleted(app: Application) -> laravel::Result<()> {
    let vault = storage::fake("vault")?;
    let owner = User::factory().create().await?;
    let response = app
        .post("/api/files")
        .acting_as(&owner)
        .attach(
            "file",
            Attachment::from_data("my report", "report.html").mime("text/html"),
        )
        .await;
    let file = response
        .assert_created()
        .assert_json_path("name", "report.html")
        .assert_json_path("mime_type", "application/octet-stream")
        .assert_json_path("size", 9)
        .assert_json_missing_path("storage_key")
        .json();
    let id = file["id"].as_u64().unwrap();
    let saved = StoredFile::query()
        .filter(StoredFile::id.eq(id))
        .first_or_fail()
        .await?;
    let storage_path = format!("files/{}", saved.storage_key);
    vault.assert_contents(&storage_path, "my report").await;

    let share_path = format!("/f/{}", saved.identifier);
    assert!(file["url"].as_str().unwrap().ends_with(&share_path));
    let partial = app.get(&share_path).header("range", "bytes=0-1").await;
    partial
        .assert_status(206)
        .assert_header("content-range", "bytes 0-1/9")
        .assert_header("cache-control", "private, no-store")
        .assert_header("x-content-type-options", "nosniff")
        .assert_header_contains("content-disposition", "attachment");
    assert_eq!(partial.text(), "my");

    app.delete(format!("/api/files/{id}"))
        .acting_as(&owner)
        .await
        .assert_no_content();
    app.get(&share_path).await.assert_not_found();
    assert!(!StoredFile::query().filter(StoredFile::id.eq(id)).exists().await?);
    vault.assert_missing(&storage_path).await;
    Ok(())
}

#[laravel::test]
async fn uploads_can_be_created_directly_in_an_owned_folder(app: Application) -> laravel::Result<()> {
    let vault = storage::fake("vault")?;
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let folder = create!(Folder {
        user_id: owner.id,
        name: "Travel"
    })
    .await?;
    let folder_id = folder.id.to_string();
    let files_url = format!("/api/folders/{}/files", folder.id);

    app.post("/api/files")
        .acting_as(&other)
        .header("accept", "application/json")
        .form([("folder_id", folder_id.as_str())])
        .attach("file", Attachment::from_data("notes", "notes.txt"))
        .await
        .assert_unprocessable()
        .assert_invalid(&["folder_id"]);
    assert!(vault.files("files").try_next().await?.is_none());

    let response = app
        .post("/api/files")
        .acting_as(&owner)
        .form([("folder_id", folder_id.as_str())])
        .attach("file", Attachment::from_data("notes", "notes.txt"))
        .await;
    let file = response.assert_created().json();

    app.get(&files_url)
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("data.0.id", &file["id"]);
    app.assert_database_count("folder_file", 1).await;

    Ok(())
}

#[laravel::test]
async fn file_management_is_owner_scoped_and_links_can_be_revoked(app: Application) -> laravel::Result<()> {
    storage::fake("vault")?;
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    app.get("/api/files")
        .header("accept", "application/json")
        .await
        .assert_unauthorized();

    let file = app
        .post("/api/files")
        .acting_as(&owner)
        .attach("file", Attachment::from_data("notes", "100% notes.txt"))
        .await
        .assert_created()
        .json();
    let id = file["id"].as_u64().unwrap();
    let path = format!("/api/files/{id}");
    let identifier = file["identifier"].as_str().unwrap();

    app.get(&path).acting_as(&other).await.assert_not_found();
    app.get("/api/files")
        .acting_as(&other)
        .await
        .assert_json_count_at("data", 0);
    app.get("/api/files?q=%25")
        .acting_as(&owner)
        .await
        .assert_json_count_at("data", 1);
    app.get("/api/files?q=absent")
        .acting_as(&owner)
        .await
        .assert_json_count_at("data", 0);
    app.patch(&path)
        .acting_as(&owner)
        .json(json!({ "name": "../other" }))
        .await
        .assert_invalid(&["name"]);
    app.patch(&path)
        .acting_as(&owner)
        .json(json!({ "is_public": false }))
        .await
        .assert_ok()
        .assert_json_path("name", "100% notes.txt")
        .assert_json_path("url", json!(null));

    app.get(format!("/f/{identifier}")).await.assert_not_found();
    app.get(format!("{path}/download"))
        .acting_as(&other)
        .await
        .assert_not_found();
    let download = app.get(format!("{path}/download")).acting_as(&owner).await;
    download.assert_ok();
    assert_eq!(download.text(), "notes");
    Ok(())
}

#[laravel::test]
async fn a_quota_rejection_leaves_no_new_storage_object(app: Application) -> laravel::Result<()> {
    storage::fake("vault")?;
    let mut owner = User::factory().create().await?;
    update!(owner {
        quota_bytes: Some(5i64)
    })
    .await?;

    app.post("/api/files")
        .acting_as(&owner)
        .header("accept", "application/json")
        .await
        .assert_invalid(&["file"]);
    app.post("/api/files")
        .acting_as(&owner)
        .attach("file", Attachment::from_data("123", "first.txt"))
        .await
        .assert_created();
    app.post("/api/files")
        .acting_as(&owner)
        .header("accept", "application/json")
        .attach("file", Attachment::from_data("456", "second.txt"))
        .await
        .assert_invalid(&["file"]);
    assert_eq!(
        StoredFile::query()
            .filter(StoredFile::user_id.eq(owner.id))
            .count()
            .await?,
        1
    );
    let objects: Vec<String> = storage::disk("vault")?.all_files("files").try_collect().await?;
    assert_eq!(objects.len(), 1);
    Ok(())
}
