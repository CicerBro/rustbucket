use std::io::Cursor;

use app::jobs::file_thumbnail::FileThumbnail;
use app::models::{StoredFile, User};
use image::{DynamicImage, ImageFormat};
use laravel::http::client::Attachment;
use laravel::model::update;
use laravel::testing::prelude::*;
use laravel::{queue, storage};

#[laravel::test]
async fn thumbnails_are_queued_and_accessible_only_to_file_owners(app: Application) -> laravel::Result<()> {
    let queue = queue::fake();
    let vault = storage::fake("vault")?;
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;

    let file = app
        .post("/api/files")
        .acting_as(&owner)
        .attach("file", Attachment::from_data(png(1024, 512)?, "landscape.png"))
        .form([("is_public", "false")])
        .await
        .assert_created()
        .json();
    let id = file["id"].as_u64().unwrap();
    queue.assert_pushed_where::<FileThumbnail>(|job| job.file_id == id);

    let url = format!("/api/files/{id}/thumbnail");
    app.get(&url).acting_as(&owner).await.assert_not_found();
    FileThumbnail { file_id: id }.handle().await?;

    app.get(&url)
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_header("content-type", "image/webp")
        .assert_header("cache-control", "private, no-store");
    app.get(&url).acting_as(&other).await.assert_not_found();
    app.get(&url).await.assert_unauthorized();

    let file = StoredFile::find_or_fail(id).await?;
    let preview_path = format!("thumbnails/{}.webp", file.storage_key);
    let bytes = vault.get(&preview_path).await?;
    let thumbnail = image::load_from_memory_with_format(&bytes, ImageFormat::WebP).map_err(std::io::Error::other)?;
    assert_eq!((thumbnail.width(), thumbnail.height()), (512, 256));

    app.delete(format!("/api/files/{id}"))
        .acting_as(&owner)
        .await
        .assert_no_content();
    FileThumbnail { file_id: id }.handle().await?;
    vault.assert_missing(&preview_path).await;

    Ok(())
}

#[laravel::test]
async fn disabling_thumbnails_skips_queued_and_new_uploads(app: Application) -> laravel::Result<()> {
    let queue = queue::fake();
    let vault = storage::fake("vault")?;
    let mut admin = User::factory().create().await?;
    update!(admin { is_admin: true }).await?;
    let owner = User::factory().create().await?;
    let image = png(64, 64)?;
    let file = app
        .post("/api/files")
        .acting_as(&owner)
        .attach("file", Attachment::from_data(image.clone(), "before.png"))
        .await
        .assert_created()
        .json();
    let id = file["id"].as_u64().unwrap();
    queue.assert_pushed_times::<FileThumbnail>(1);

    app.patch("/admin/settings")
        .acting_as(&admin)
        .json(json!({ "thumbnails_enabled": false }))
        .await
        .assert_ok();
    FileThumbnail { file_id: id }.handle().await?;
    let file = StoredFile::find_or_fail(id).await?;
    vault
        .assert_missing(&format!("thumbnails/{}.webp", file.storage_key))
        .await;

    app.post("/api/files")
        .acting_as(&owner)
        .attach("file", Attachment::from_data(image, "after.png"))
        .await
        .assert_created();
    queue.assert_pushed_times::<FileThumbnail>(1);

    Ok(())
}

#[laravel::test]
async fn unsupported_and_oversized_images_remain_available_as_originals(app: Application) -> laravel::Result<()> {
    let queue = queue::fake();
    let vault = storage::fake("vault")?;
    let owner = User::factory().create().await?;

    app.post("/api/files")
        .acting_as(&owner)
        .attach("file", Attachment::from_data("<svg></svg>", "vector.svg"))
        .await
        .assert_created();
    queue.assert_pushed_times::<FileThumbnail>(0);

    let image = app
        .post("/api/files")
        .acting_as(&owner)
        .attach("file", Attachment::from_data(png(4097, 1)?, "panorama.png"))
        .await
        .assert_created()
        .json();
    let id = image["id"].as_u64().unwrap();
    queue.assert_pushed_where::<FileThumbnail>(|job| job.file_id == id);
    FileThumbnail { file_id: id }.handle().await?;

    let file = StoredFile::find_or_fail(id).await?;
    vault
        .assert_missing(&format!("thumbnails/{}.webp", file.storage_key))
        .await;
    app.get(format!("/api/files/{id}/download"))
        .acting_as(&owner)
        .await
        .assert_ok();

    Ok(())
}

fn png(width: u32, height: u32) -> laravel::Result<Vec<u8>> {
    let mut buffer = Cursor::new(Vec::new());
    DynamicImage::new_rgba8(width, height)
        .write_to(&mut buffer, ImageFormat::Png)
        .map_err(std::io::Error::other)?;
    Ok(buffer.into_inner())
}
