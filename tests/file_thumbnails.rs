use std::io::Cursor;

use app::jobs::file_thumbnail::FileThumbnail;
use app::models::{StoredFile, User};
use image::{DynamicImage, ImageFormat};
use laravel::http::client::Attachment;
use laravel::model::{create, update};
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
async fn console_regenerates_missing_or_all_image_thumbnails(app: Application) -> laravel::Result<()> {
    let _queue = queue::fake();
    let vault = storage::fake("vault")?;
    let owner = User::factory().create().await?;
    let file = app
        .post("/api/files")
        .acting_as(&owner)
        .attach("file", Attachment::from_data(png(64, 32)?, "landscape.png"))
        .await
        .assert_created()
        .json();
    let file = StoredFile::find_or_fail(file["id"].as_u64().unwrap()).await?;
    let path = format!("thumbnails/{}.webp", file.storage_key);

    app.command("app:thumbnails:regenerate")
        .await
        .assert_successful()
        .assert_error_output_contains("Thumbnails generated: 1");
    let thumbnail = vault.get(&path).await?;
    vault.put(&path, "stale thumbnail").await?;

    app.command("app:thumbnails:regenerate --missing")
        .await
        .assert_successful()
        .assert_error_output_contains("Thumbnails generated: 0");
    vault.assert_contents(&path, "stale thumbnail").await;

    app.command("app:thumbnails:regenerate --all")
        .await
        .assert_successful()
        .assert_error_output_contains("Thumbnails generated: 1");
    assert_eq!(vault.get(&path).await?, thumbnail);

    vault.delete(&format!("files/{}", file.storage_key)).await?;
    app.command("app:thumbnails:regenerate --all")
        .await
        .assert_successful()
        .assert_error_output_contains("Thumbnails generated: 0");
    assert_eq!(vault.get(&path).await?, thumbnail);

    Ok(())
}

#[laravel::test]
async fn heic_uploads_and_regeneration_create_webp_thumbnails(app: Application) -> laravel::Result<()> {
    let queue = queue::fake();
    let vault = storage::fake("vault")?;
    let owner = User::factory().create().await?;
    let source = include_bytes!("fixtures/landscape.heic").as_slice();
    let file = app
        .post("/api/files")
        .acting_as(&owner)
        .attach("file", Attachment::from_data(source, "landscape.heic"))
        .await
        .assert_created()
        .assert_json_path("mime_type", "image/heif")
        .json();
    let id = file["id"].as_u64().unwrap();
    queue.assert_pushed_where::<FileThumbnail>(|job| job.file_id == id);
    FileThumbnail { file_id: id }.handle().await?;

    let file = StoredFile::find_or_fail(id).await?;
    let path = format!("thumbnails/{}.webp", file.storage_key);
    let bytes = vault.get(&path).await?;
    let thumbnail = image::load_from_memory_with_format(&bytes, ImageFormat::WebP).map_err(std::io::Error::other)?;
    assert_eq!((thumbnail.width(), thumbnail.height()), (512, 256));

    vault.delete(&path).await?;
    app.command("app:thumbnails:regenerate --missing")
        .await
        .assert_successful()
        .assert_error_output_contains("Thumbnails generated: 1");
    assert_eq!(vault.get(&path).await?, bytes);

    let thumbnail_url = format!("/library/files/{id}/thumbnail");
    app.get("/dashboard/gallery")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_inertia()
        .equals("media.data.0.sources.thumbnail", &thumbnail_url);
    app.get(thumbnail_url)
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_header("content-type", "image/webp");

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
    app.command("app:thumbnails:regenerate --all")
        .await
        .assert_successful()
        .assert_error_output_contains("Thumbnail generation is disabled");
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

#[laravel::test]
async fn video_thumbnail_uploads_use_the_existing_preview_and_storage(app: Application) -> laravel::Result<()> {
    let vault = storage::fake("vault")?;
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let file = create!(StoredFile {
        user_id: owner.id,
        identifier: "browser-video",
        storage_key: "browser-video",
        name: "browser-video.mp4",
        size: 1024,
        mime_type: "video/mp4",
        is_public: false,
    })
    .await?;
    let url = format!("/library/files/{}/thumbnail", file.id);
    let frame = Attachment::from_data(png(1024, 512)?, "frame.png");

    app.put(&url)
        .header("Accept", "application/json")
        .attach("file", frame.clone())
        .await
        .assert_unauthorized();
    app.put(&url)
        .acting_as(&other)
        .attach("file", frame.clone())
        .await
        .assert_not_found();
    app.put(&url)
        .acting_as(&owner)
        .header("Accept", "application/json")
        .attach("file", Attachment::from_data("not an image", "frame.png"))
        .await
        .assert_unprocessable();
    app.put(&url)
        .acting_as(&owner)
        .attach("file", frame)
        .await
        .assert_no_content();

    app.get("/dashboard/gallery")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_inertia()
        .equals("media.data.0.sources.thumbnail", &url);
    app.get(&url)
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_header("content-type", "image/webp");
    app.get(&url).acting_as(&other).await.assert_not_found();

    let frame_bytes = vault.get("thumbnails/browser-video.webp").await?;
    let preview =
        image::load_from_memory_with_format(&frame_bytes, ImageFormat::WebP).map_err(std::io::Error::other)?;
    assert_eq!((preview.width(), preview.height()), (512, 256));

    Ok(())
}

fn png(width: u32, height: u32) -> laravel::Result<Vec<u8>> {
    let mut buffer = Cursor::new(Vec::new());
    DynamicImage::new_rgba8(width, height)
        .write_to(&mut buffer, ImageFormat::Png)
        .map_err(std::io::Error::other)?;
    Ok(buffer.into_inner())
}
