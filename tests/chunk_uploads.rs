use app::actions::chunk_uploads;
use app::models::{Folder, StoredFile, User};
use laravel::http::client::Attachment;
use laravel::model::create;
use laravel::storage;
use laravel::stream::TryStreamExt;
use laravel::testing::prelude::*;

#[laravel::test]
async fn chunks_resume_out_of_order_and_completion_is_idempotent(app: Application) -> laravel::Result<()> {
    let staging = storage::fake("staging")?;
    let vault = storage::fake("vault")?;
    let owner = User::factory().create().await?;
    let another_user = User::factory().create().await?;
    let folder = create!(Folder {
        user_id: owner.id,
        name: "Archives"
    })
    .await?;
    let part_size = 4 * 1024 * 1024;
    let first = vec![b'a'; part_size];
    let last = b"tail";

    app.post("/api/uploads")
        .acting_as(&another_user)
        .json(json!({ "name": "archive.bin", "size": 1, "folder_id": folder.id }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["folder_id"]);

    let created = app
        .post("/api/uploads")
        .acting_as(&owner)
        .json(json!({
            "name": "archive.bin",
            "size": first.len() + last.len(),
            "is_public": false,
            "folder_id": folder.id
        }))
        .await;
    created
        .assert_created()
        .assert_json_path("folder_id", folder.id)
        .assert_json_path("chunk_count", 2)
        .assert_json_path("chunk_size", part_size);
    let identifier = created.json()["id"].as_str().unwrap().to_owned();
    let upload = format!("/api/uploads/{identifier}");
    let completion = format!("{upload}/completion");
    let first_url = format!("{upload}/chunks/0");
    let last_url = format!("{upload}/chunks/1");

    app.get(&upload)
        .header("accept", "application/json")
        .await
        .assert_unauthorized();

    app.get(&upload).acting_as(&another_user).await.assert_not_found();

    app.put(&last_url)
        .acting_as(&owner)
        .header("accept", "application/json")
        .attach("file", Attachment::from_data(b"bad".to_vec(), "part"))
        .await
        .assert_unprocessable();

    for data in [last.as_slice(), last.as_slice()] {
        app.put(&last_url)
            .acting_as(&owner)
            .attach("file", Attachment::from_data(data.to_vec(), "part"))
            .await
            .assert_no_content();
    }

    app.put(&last_url)
        .acting_as(&owner)
        .header("accept", "application/json")
        .attach("file", Attachment::from_data(b"diff".to_vec(), "part"))
        .await
        .assert_status(409);

    app.get(&upload)
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("received_chunks", json!([1]));

    app.post(&completion)
        .acting_as(&owner)
        .header("accept", "application/json")
        .await
        .assert_status(409);

    app.put(&first_url)
        .acting_as(&owner)
        .attach("file", Attachment::from_data(first.clone(), "part"))
        .await
        .assert_no_content();

    let completed = app.post(&completion).acting_as(&owner).await;
    completed
        .assert_ok()
        .assert_json_path("identifier", &identifier)
        .assert_json_path("is_public", false);
    let file_id = completed.json()["id"].as_u64().unwrap();

    app.post(&completion)
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("id", file_id);

    let file = StoredFile::find_or_fail(file_id).await?;
    let expected = [first.as_slice(), last.as_slice()].concat();
    vault
        .assert_contents(&format!("files/{}", file.storage_key), expected)
        .await;
    assert!(!staging.directory_exists(&format!("uploads/{identifier}")).await?);
    app.assert_database_count("stored_files", 1).await;
    app.get(format!("/api/folders/{}/files", folder.id))
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("data.0.id", file_id);
    app.assert_database_count("folder_file", 1).await;

    Ok(())
}

#[laravel::test]
async fn a_removed_upload_destination_cannot_silently_put_chunks_in_the_root(app: Application) -> laravel::Result<()> {
    let _staging = storage::fake("staging")?;
    let vault = storage::fake("vault")?;
    let owner = User::factory().create().await?;
    let folder = create!(Folder {
        user_id: owner.id,
        name: "Archives"
    })
    .await?;
    let response = app
        .post("/api/uploads")
        .acting_as(&owner)
        .json(json!({ "name": "archive.bin", "size": 4, "folder_id": folder.id }))
        .await;
    let upload = response.assert_created().json();
    let id = upload["id"].as_str().unwrap();

    app.put(format!("/api/uploads/{id}/chunks/0"))
        .acting_as(&owner)
        .attach("file", Attachment::from_data("data", "part"))
        .await
        .assert_no_content();
    app.delete(format!("/api/folders/{}", folder.id))
        .acting_as(&owner)
        .await
        .assert_no_content();

    app.post(format!("/api/uploads/{id}/completion"))
        .acting_as(&owner)
        .header("accept", "application/json")
        .await
        .assert_unprocessable()
        .assert_invalid(&["folder_id"]);
    app.assert_database_count("stored_files", 0).await;
    assert!(vault.files("files").try_next().await?.is_none());

    Ok(())
}

#[laravel::test]
async fn expired_uploads_are_unavailable_and_pruning_removes_staged_parts(app: Application) -> laravel::Result<()> {
    let staging = storage::fake("staging")?;
    let owner = User::factory().create().await?;
    let created = app
        .post("/api/uploads")
        .acting_as(&owner)
        .json(json!({ "name": "report.txt", "size": 6 }))
        .await;
    created.assert_created();
    let identifier = created.json()["id"].as_str().unwrap().to_owned();
    let upload = format!("/api/uploads/{identifier}");
    let directory = format!("uploads/{identifier}");

    app.put(format!("{upload}/chunks/0"))
        .acting_as(&owner)
        .attach("file", Attachment::from_data(b"report".to_vec(), "part"))
        .await
        .assert_no_content();
    assert!(staging.directory_exists(&directory).await?);

    app.travel(25.hours());
    app.get(&upload).acting_as(&owner).await.assert_not_found();
    chunk_uploads::prune().await?;

    app.assert_database_missing("upload_sessions", json!({ "identifier": identifier }))
        .await;
    assert!(!staging.directory_exists(&directory).await?);

    Ok(())
}
