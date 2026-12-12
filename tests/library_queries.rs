mod support;
use support::Queries;

use app::models::{Folder, ShortLink, StoredFile, Tag, User};
use laravel::http::client::Attachment;
use laravel::model::{create, update};
use laravel::storage;
use laravel::testing::prelude::*;

impl Queries {
    fn assert_page_queries(&self, expected: usize) {
        let sql = self.take();
        for table in ["instance_settings", "instance_brand_images"] {
            assert_eq!(
                sql.iter().filter(|query| query.contains(table)).count(),
                expected,
                "{sql:?}"
            );
        }
    }
}

#[laravel::test]
async fn only_page_responses_load_brand_and_settings_once(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let vault = storage::fake("vault")?;
    let _staging = storage::fake("staging")?;
    let file = stored_file(&owner).await?;
    vault
        .put(&format!("thumbnails/{}.webp", file.storage_key), "thumbnail")
        .await?;
    create!(ShortLink {
        user_id: owner.id,
        identifier: "redirect",
        destination: "https://example.com/"
    })
    .await?;
    let upload = app
        .post("/library/uploads")
        .acting_as(&owner)
        .json(json!({"name":"file.bin","size":1}))
        .await;
    let upload = upload.assert_created().json();
    let id = upload["id"].as_str().unwrap();
    let queries = Queries::listen();

    let page = app
        .get("/dashboard/files")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_inertia();
    page.component("Files").has("brand");
    queries.assert_page_queries(1);
    page.reload().await.component("Files").has("brand");
    queries.assert_page_queries(1);

    app.get("/library/files").acting_as(&owner).await.assert_ok();
    app.get(format!("/library/files/{}/thumbnail", file.id))
        .acting_as(&owner)
        .await
        .assert_ok();
    app.get("/l/redirect").await.assert_redirect_to("https://example.com/");
    app.put(format!("/library/uploads/{id}/chunks/0"))
        .acting_as(&owner)
        .attach("file", Attachment::from_data(vec![b'x'], "chunk"))
        .await
        .assert_no_content();
    queries.assert_page_queries(0);
    Ok(())
}

#[laravel::test]
async fn file_and_tag_query_count_is_flat_across_page_sizes(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let tag = create!(Tag {
        user_id: owner.id,
        name: "notes"
    })
    .await?;
    let queries = Queries::listen();
    let mut baseline = None;
    for count in 1..=100 {
        let file = stored_file(&owner).await?;
        tag.files().attach(file.id).await?;
        if !matches!(count, 1 | 30 | 100) {
            continue;
        }
        let mut totals = Vec::new();
        for prefix in ["library", "api"] {
            queries.take();
            app.get(format!("/{prefix}/files?per_page={count}"))
                .acting_as(&owner)
                .await
                .assert_ok()
                .assert_json_path("total", count)
                .assert_json_path(format!("data.{}.tags.0.name", count - 1).as_str(), "notes");
            let sql = queries.take();
            assert!(sql.iter().any(|query| query.contains("file_tag")), "{sql:?}");
            totals.push(sql.len());
        }
        assert_eq!(&totals, baseline.get_or_insert_with(|| totals.clone()));
    }
    Ok(())
}

#[laravel::test]
async fn account_cleanup_disables_existing_public_file_folder_and_link_urls(app: Application) -> laravel::Result<()> {
    let mut owner = User::factory().create().await?;
    let vault = storage::fake("vault")?;
    let file = stored_file(&owner).await?;
    vault.put(&format!("files/{}", file.storage_key), "contents").await?;
    let folder = create!(Folder {
        user_id: owner.id,
        name: "Public",
        share_token: "folder"
    })
    .await?;
    folder.files().attach(file.id).await?;
    create!(ShortLink {
        user_id: owner.id,
        identifier: "go-now",
        destination: "https://example.com/"
    })
    .await?;
    let path = format!("/f/{}", file.identifier);
    app.get(&path).await.assert_ok();
    app.get("/a/folder")
        .await
        .assert_ok()
        .assert_json_path("files.total", 1);
    app.get("/l/go-now").await.assert_redirect_to("https://example.com/");
    update!(owner { is_deleting: true }).await?;
    for url in [&path[..], "/a/folder", "/l/go-now"] {
        app.get(url).await.assert_not_found();
    }
    Ok(())
}

async fn stored_file(owner: &User) -> laravel::Result<StoredFile> {
    create!(StoredFile {
        user_id: owner.id,
        identifier: laravel::str::random(32),
        storage_key: laravel::str::random(32),
        name: "notes.txt",
        mime_type: "text/plain",
        size: 8_u64,
        is_public: true,
    })
    .await
}
