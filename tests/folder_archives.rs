use std::io::Read;

use app::actions::folder_archives;
use app::models::{Folder, StoredFile, User};
use laravel::http::client::Attachment;
use laravel::model::update;
use laravel::storage;
use laravel::testing::prelude::*;
use zip::ZipArchive;

#[laravel::test]
async fn folder_archives_follow_the_admin_toggle_and_preserve_owned_files(app: Application) -> laravel::Result<()> {
    let _vault = storage::fake("vault")?;
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let mut admin = User::factory().create().await?;
    update!(admin { is_admin: true }).await?;

    let created = app
        .post("/library/folders")
        .acting_as(&owner)
        .json(json!({ "name": "Notes" }))
        .await;
    let folder_id = created.assert_created().json()["id"].as_u64().unwrap();
    let path = format!("/library/folders/{folder_id}/archive");

    app.get(&path).acting_as(&owner).await.assert_forbidden();
    app.get(&path)
        .header("accept", "application/json")
        .await
        .assert_unauthorized();

    app.patch("/admin/settings")
        .acting_as(&admin)
        .json(json!({ "folder_zip_enabled": true }))
        .await
        .assert_ok();

    for (name, contents, public) in [
        ("Notes.txt", "public notes", "true"),
        ("notes.txt", "private notes", "false"),
    ] {
        let response = app
            .post("/api/files")
            .acting_as(&owner)
            .form([("is_public", public)])
            .attach("file", Attachment::from_data(contents, name))
            .await;
        let file_id = response.assert_created().json()["id"].as_u64().unwrap();
        app.put(format!("/library/folders/{folder_id}/files/{file_id}"))
            .acting_as(&owner)
            .await
            .assert_no_content();
    }

    app.get(&path).acting_as(&other).await.assert_not_found();
    app.get(&path).acting_as(&admin).await.assert_not_found();
    app.get(&path)
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_download("Notes.zip")
        .assert_header("cache-control", "private, no-store")
        .assert_header("content-type", "application/zip");

    let folder = Folder::find_or_fail(folder_id).await?;
    let (archive, _slot) = folder_archives::build(&folder).await?;
    let mut archive = ZipArchive::new(archive).map_err(std::io::Error::other)?;
    assert_eq!(archive.len(), 2);
    for (index, expected) in [(0, "public notes"), (1, "private notes")] {
        let mut entry = archive.by_index(index).map_err(std::io::Error::other)?;
        assert!(entry.enclosed_name().is_some_and(|path| path.components().count() == 1));
        let name = entry.name().map_err(std::io::Error::other)?;
        if index == 0 {
            assert_eq!(name, "Notes.txt");
        } else {
            assert!(name.ends_with("-notes.txt"));
        }
        let mut contents = String::new();
        entry.read_to_string(&mut contents)?;
        assert_eq!(contents, expected);
    }

    app.patch("/admin/settings")
        .acting_as(&admin)
        .json(json!({ "folder_zip_enabled": false }))
        .await
        .assert_ok();
    app.get(&path).acting_as(&owner).await.assert_forbidden();

    Ok(())
}

#[laravel::test]
async fn folder_archives_reject_oversized_folders_before_opening_storage(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let mut admin = User::factory().create().await?;
    update!(admin { is_admin: true }).await?;
    app.patch("/admin/settings")
        .acting_as(&admin)
        .json(json!({ "folder_zip_enabled": true }))
        .await
        .assert_ok();

    let response = app
        .post("/api/folders")
        .acting_as(&owner)
        .json(json!({ "name": "Large" }))
        .await;
    let folder_id = response.assert_created().json()["id"].as_u64().unwrap();
    let file = laravel::model::create!(StoredFile {
        user_id: owner.id,
        identifier: "oversized",
        storage_key: "missing-object",
        name: "large.zip",
        mime_type: "application/zip",
        size: 536_870_913_u64,
        is_public: false,
    })
    .await?;
    app.put(format!("/api/folders/{folder_id}/files/{}", file.id))
        .acting_as(&owner)
        .await
        .assert_no_content();
    app.get(format!("/api/folders/{folder_id}/archive"))
        .acting_as(&owner)
        .header("accept", "application/json")
        .await
        .assert_unprocessable()
        .assert_json_path("message", "A ZIP archive can contain up to 1,000 files and 512 MiB.");

    Ok(())
}
