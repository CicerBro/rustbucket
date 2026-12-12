use app::models::{Folder, StoredFile, User};
use laravel::http::client::Attachment;
use laravel::model::{create, update};
use laravel::storage;
use laravel::testing::prelude::*;

#[laravel::test]
async fn file_manager_opens_only_owned_folders_and_keeps_legacy_links(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let folder = create!(Folder {
        user_id: owner.id,
        name: "Receipts",
    })
    .await?;

    app.get("/dashboard/files")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Files")
        .equals("folder", json!(null))
        .equals("zip_enabled", false)
        .has("max_file_bytes");

    for parameter in ["folder_id", "upload_folder_id"] {
        let path = format!("/dashboard/files?{parameter}={}", folder.id);
        app.get(&path)
            .acting_as(&owner)
            .await
            .assert_ok()
            .assert_inertia()
            .component("Files")
            .equals("folder.id", folder.id)
            .equals("folder.name", "Receipts");
        app.get(&path).acting_as(&other).await.assert_not_found();
    }
    app.get(format!("/dashboard/files?folder_id={}", folder.id + 100_000))
        .acting_as(&owner)
        .await
        .assert_not_found();

    app.get("/dashboard/folders")
        .acting_as(&owner)
        .await
        .assert_redirect_to(laravel::url::to("/dashboard/files"));
    Ok(())
}

#[laravel::test]
async fn manager_browses_root_files_and_folder_uploads_without_duplicate_records(
    app: Application,
) -> laravel::Result<()> {
    let _vault = storage::fake("vault")?;
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let folder = create!(Folder {
        user_id: owner.id,
        name: "Receipts",
    })
    .await?;
    create!(Folder {
        user_id: other.id,
        name: "Old receipts",
    })
    .await?;
    create!(Folder {
        user_id: owner.id,
        name: "Ideas",
    })
    .await?;

    app.post("/library/files")
        .acting_as(&owner)
        .attach("file", Attachment::from_data("todo", "notes.txt"))
        .await
        .assert_created();
    let folder_id = folder.id.to_string();
    app.post("/library/files")
        .acting_as(&owner)
        .form([("folder_id", folder_id.as_str()), ("is_public", "false")])
        .attach("file", Attachment::from_data("receipt", "receipt.txt"))
        .await
        .assert_created();

    app.get("/library/files?unfiled=1")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_count_at("data", 1)
        .assert_json_path("data.0.name", "notes.txt");
    app.get(format!("/library/files?folder_id={folder_id}&q=receipt"))
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_count_at("data", 1)
        .assert_json_path("data.0.name", "receipt.txt")
        .assert_json_path("data.0.is_public", false);
    app.get(format!("/library/files?exclude_folder_id={folder_id}"))
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_count_at("data", 1)
        .assert_json_path("data.0.name", "notes.txt");
    app.get("/api/files")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_count_at("data", 2);
    app.get("/library/folders?page=1&q=receipts")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_count_at("data", 1)
        .assert_json_path("data.0.id", folder.id);
    app.assert_database_count("folder_file", 1).await;

    app.delete(format!("/library/folders/{folder_id}"))
        .acting_as(&owner)
        .await
        .assert_no_content();
    app.get("/library/files?unfiled=1")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_count_at("data", 2);

    Ok(())
}

#[laravel::test]
async fn folder_batch_rejects_an_invalid_selection_before_attaching(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let folder = create!(Folder {
        user_id: owner.id,
        name: "Receipts",
    })
    .await?;
    let file = store_file(&owner, "receipt.txt").await?;
    let foreign = store_file(&other, "foreign.txt").await?;
    let path = format!("/library/folders/{}/files", folder.id);

    app.put(&path)
        .json(json!({ "ids": [file.id] }))
        .await
        .assert_unauthorized();
    app.put(&path)
        .acting_as(&other)
        .json(json!({ "ids": [foreign.id] }))
        .await
        .assert_not_found();
    for ids in [vec![], vec![file.id, file.id], (1..=101).collect()] {
        app.put(&path)
            .acting_as(&owner)
            .json(json!({ "ids": ids }))
            .await
            .assert_unprocessable()
            .assert_invalid(&["ids"]);
    }
    for unavailable in [foreign.id, foreign.id + 100_000] {
        app.put(&path)
            .acting_as(&owner)
            .json(json!({ "ids": [file.id, unavailable] }))
            .await
            .assert_not_found();
    }
    app.assert_database_count("folder_file", 0).await;

    Ok(())
}

#[laravel::test]
async fn folder_batch_attaches_available_files_and_reports_deleting_files_on_retry(
    app: Application,
) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let folder = create!(Folder {
        user_id: owner.id,
        name: "Receipts",
    })
    .await?;
    let mut ids = Vec::new();
    for number in 1..=30 {
        ids.push(store_file(&owner, &format!("receipt-{number}.txt")).await?.id);
    }
    ids.reverse();
    folder.files().attach(ids[0]).await?;
    let mut deleting = store_file(&owner, "deleting.txt").await?;
    update!(deleting { is_deleting: true }).await?;
    let mut selection = ids.clone();
    selection.insert(1, deleting.id);
    let path = format!("/library/folders/{}/files", folder.id);

    for _ in 0..2 {
        app.put(&path)
            .acting_as(&owner)
            .json(json!({ "ids": selection }))
            .await
            .assert_ok()
            .assert_json_path("added_ids", json!(ids))
            .assert_json_path("remaining_ids", json!([deleting.id]));
        app.assert_database_count("folder_file", 30).await;
        app.assert_database_missing("folder_file", json!({ "file_id": deleting.id }))
            .await;
    }

    Ok(())
}

#[laravel::test]
async fn bulk_delete_validates_the_entire_selection_before_deleting_files(app: Application) -> laravel::Result<()> {
    let vault = storage::fake("vault")?;
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let first = store_file(&owner, "first.txt").await?;
    let second = store_file(&owner, "second.txt").await?;
    let foreign = store_file(&other, "foreign.txt").await?;
    for file in [&first, &second, &foreign] {
        vault.put(&format!("files/{}", file.storage_key), "contents").await?;
    }

    let path = "/library/files";
    app.delete(path)
        .json(json!({ "ids": [first.id] }))
        .await
        .assert_unauthorized();
    for ids in [vec![], vec![first.id, first.id], (1..=101).collect()] {
        app.delete(path)
            .acting_as(&owner)
            .json(json!({ "ids": ids }))
            .await
            .assert_unprocessable()
            .assert_invalid(&["ids"]);
    }
    for unavailable in [foreign.id, foreign.id + 100_000] {
        app.delete(path)
            .acting_as(&owner)
            .json(json!({ "ids": [first.id, unavailable] }))
            .await
            .assert_not_found();
        app.assert_model_exists(&first).await;
        vault.assert_exists("files/first.txt").await;
    }

    app.delete(path)
        .acting_as(&owner)
        .json(json!({ "ids": [first.id, second.id] }))
        .await
        .assert_no_content();
    app.assert_model_missing(&first).await;
    app.assert_model_missing(&second).await;
    app.assert_model_exists(&foreign).await;
    vault.assert_missing("files/first.txt").await;
    vault.assert_missing("files/second.txt").await;
    vault.assert_exists("files/foreign.txt").await;

    Ok(())
}

#[laravel::test]
async fn bulk_delete_returns_remaining_ids_when_storage_fails_and_can_retry(app: Application) -> laravel::Result<()> {
    let vault = storage::fake("vault")?;
    let owner = User::factory().create().await?;
    let first = store_file(&owner, "first.txt").await?;
    let second = store_file(&owner, "second.txt").await?;
    let third = store_file(&owner, "third.txt").await?;
    vault.put("files/first.txt", "contents").await?;
    vault.make_directory("files/second.txt").await?;
    vault.put("files/third.txt", "contents").await?;

    app.delete("/library/files")
        .acting_as(&owner)
        .json(json!({ "ids": [first.id, second.id, third.id] }))
        .await
        .assert_ok()
        .assert_json_path("remaining_ids", json!([second.id, third.id]));
    app.assert_model_missing(&first).await;
    assert!(StoredFile::find_or_fail(second.id).await?.is_deleting);
    assert!(!StoredFile::find_or_fail(third.id).await?.is_deleting);
    vault.assert_missing("files/first.txt").await;
    vault.assert_exists("files/third.txt").await;

    vault.delete_directory("files/second.txt").await?;
    app.delete("/library/files")
        .acting_as(&owner)
        .json(json!({ "ids": [second.id, third.id] }))
        .await
        .assert_no_content();
    app.assert_model_missing(&second).await;
    app.assert_model_missing(&third).await;
    vault.assert_missing("files/third.txt").await;

    Ok(())
}

async fn store_file(owner: &User, name: &str) -> laravel::Result<StoredFile> {
    create!(StoredFile {
        user_id: owner.id,
        identifier: name,
        storage_key: name,
        name,
        mime_type: "text/plain",
        size: 8_u64,
        is_public: false,
    })
    .await
}
