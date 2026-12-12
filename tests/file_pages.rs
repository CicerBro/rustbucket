use std::io::Cursor;

use app::models::{StoredFile, Tag, User};
use image::{DynamicImage, ImageFormat};
use laravel::http::client::Attachment;
use laravel::model::create;
use laravel::testing::prelude::*;
use laravel::{queue, storage};

#[laravel::test]
async fn gallery_shows_owned_images_and_videos_and_private_previews_require_ownership(
    app: Application,
) -> laravel::Result<()> {
    let _queue = queue::fake();
    storage::fake("vault")?;
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let mut buffer = Cursor::new(Vec::new());
    DynamicImage::new_rgba8(32, 24)
        .write_to(&mut buffer, ImageFormat::Png)
        .map_err(std::io::Error::other)?;

    let image = app
        .post("/api/files")
        .acting_as(&owner)
        .attach("file", Attachment::from_data(buffer.into_inner(), "lake.png"))
        .form([("is_public", "false")])
        .await
        .assert_created()
        .json();
    let id = image["id"].as_u64().unwrap();
    let identifier = image["identifier"].as_str().unwrap();
    let detail = format!("/dashboard/files/{id}");
    let preview = format!("/library/files/{id}/preview");

    let document = app
        .post("/api/files")
        .acting_as(&owner)
        .attach(
            "file",
            Attachment::from_data("<script></script>", "report.html").mime("image/png"),
        )
        .await
        .assert_created()
        .json();
    let document_id = document["id"].as_u64().unwrap();
    create!(StoredFile {
        user_id: owner.id,
        identifier: "gallery-video",
        storage_key: "gallery-video.mp4",
        name: "gallery-video.mp4",
        mime_type: "video/mp4",
        size: 256,
        is_public: false,
    })
    .await?;

    app.get("/dashboard/gallery")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Gallery")
        .equals("media.total", 2)
        .equals("media.data.0.name", "gallery-video.mp4")
        .equals("media.data.0.preview_kind", "video")
        .equals("media.data.1.name", "lake.png")
        .equals("media.data.1.mime_type", "image/png")
        .equals("media.data.1.url", json!(null))
        .equals("media.data.1.sources.original", &preview);
    app.get("/dashboard/gallery")
        .acting_as(&other)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Gallery")
        .equals("media.total", 0);

    app.get(&detail)
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_inertia()
        .component("File")
        .equals("file.is_public", false)
        .equals("sources.original", &preview);
    app.get(&detail).acting_as(&other).await.assert_not_found();
    app.get(&detail).await.assert_redirect_to(laravel::url::to("/login"));

    app.get(format!("/library/files/{id}/thumbnail"))
        .acting_as(&owner)
        .await
        .assert_not_found();
    app.get(&preview)
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_header("content-type", "image/png")
        .assert_header("cache-control", "private, no-store")
        .assert_header("x-content-type-options", "nosniff")
        .assert_header("content-security-policy", "sandbox; default-src 'none'")
        .assert_header_contains("content-disposition", "inline");
    app.get(&preview).acting_as(&other).await.assert_not_found();
    app.get(&preview).await.assert_redirect_to(laravel::url::to("/login"));
    app.get(format!("/f/{identifier}")).await.assert_not_found();
    app.get(format!("/library/files/{document_id}/preview"))
        .acting_as(&owner)
        .await
        .assert_not_found();

    Ok(())
}

#[laravel::test]
async fn media_previews_use_the_stored_content_type_and_support_ranges(app: Application) -> laravel::Result<()> {
    let vault = storage::fake("vault")?;
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let payload = "0123456789";

    for (name, mime_type, kind) in [
        ("photo.heic", "image/heic", "image"),
        ("photo.heif", "image/heif", "image"),
        ("track.mp3", "audio/mpeg", "audio"),
        ("clip.mp4", "video/mp4", "video"),
        ("document.pdf", "application/pdf", "pdf"),
    ] {
        let file = create!(StoredFile {
            user_id: owner.id,
            identifier: name,
            storage_key: name,
            name,
            mime_type,
            size: payload.len() as u64,
            is_public: false,
        })
        .await?;
        vault.put(&format!("files/{name}"), payload).await?;

        app.get(format!("/library/files/{}", file.id))
            .acting_as(&owner)
            .await
            .assert_ok()
            .assert_json_path("preview_kind", kind);

        let path = format!("/library/files/{}/preview", file.id);
        app.get(&path).acting_as(&other).await.assert_not_found();
        let preview = app.get(&path).acting_as(&owner).header("Range", "bytes=2-5").await;
        preview
            .assert_status(206)
            .assert_header("content-type", mime_type)
            .assert_header("content-range", "bytes 2-5/10")
            .assert_header("x-content-type-options", "nosniff")
            .assert_header_contains("content-disposition", "inline");
        assert_eq!(preview.text(), "2345");
        if kind == "pdf" {
            preview
                .assert_header("x-frame-options", "SAMEORIGIN")
                .assert_header("content-security-policy", "default-src 'none'; frame-ancestors 'self'");
        }
    }

    Ok(())
}

#[laravel::test]
async fn file_categories_compose_with_filename_and_tag_filters(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let tag = create!(Tag {
        user_id: owner.id,
        name: "Projects"
    })
    .await?;

    for (name, mime_type, category) in [
        ("lake.png", "image/png", "images"),
        ("lake.mp4", "video/mp4", "video"),
        ("lake.wav", "audio/wav", "audio"),
        ("lake.txt", "application/octet-stream", "docs"),
        ("lake.zip", "application/zip", "other"),
    ] {
        let file = create!(StoredFile {
            user_id: owner.id,
            identifier: format!("file-{name}"),
            storage_key: format!("key-{name}"),
            name,
            mime_type,
            is_public: true,
            size: 12_u64,
        })
        .await?;
        tag.files().attach(file.id).await?;

        app.get(format!("/api/files?category={category}&q=lake&tag_id={}", tag.id))
            .acting_as(&owner)
            .await
            .assert_ok()
            .assert_json_count_at("data", 1)
            .assert_json_path("data.0.name", name)
            .assert_json_path("data.0.tags.0.name", "Projects");
    }

    app.get("/api/files?category=docs&q=other")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_count_at("data", 0);

    Ok(())
}
