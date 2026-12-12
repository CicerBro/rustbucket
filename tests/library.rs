use app::models::{StoredFile, Tag, User};
use laravel::model::create;
use laravel::testing::prelude::*;

#[laravel::test]
async fn folder_sharing_respects_file_visibility_and_revocation(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let outsider = User::factory().create().await?;
    let mut public = stored_file(&owner, "public.txt", true).await?;
    let private = stored_file(&owner, "private.txt", false).await?;
    let other = stored_file(&outsider, "other.txt", true).await?;

    app.get("/api/folders")
        .header("accept", "application/json")
        .await
        .assert_unauthorized();
    app.post("/api/folders")
        .acting_as(&owner)
        .json(json!({ "name": " " }))
        .await
        .assert_invalid(&["name"]);
    let folder = app
        .post("/api/folders")
        .acting_as(&owner)
        .json(json!({ "name": "Examples" }))
        .await;
    let folder_id = folder.assert_created().json()["id"].as_u64().unwrap();
    let path = format!("/api/folders/{folder_id}");
    let share = format!("{path}/share");

    app.get(&path).acting_as(&outsider).await.assert_not_found();
    app.put(&share).acting_as(&outsider).await.assert_not_found();
    app.put(format!("{path}/files/{}", other.id))
        .acting_as(&owner)
        .await
        .assert_not_found();

    for file in [&public, &private, &public] {
        app.put(format!("{path}/files/{}", file.id))
            .acting_as(&owner)
            .await
            .assert_no_content();
    }
    app.get(format!("{path}/files"))
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("total", 2);

    let enabled = app.put(&share).acting_as(&owner).await;
    let response = enabled.assert_ok().json();
    let token = response["token"].as_str().unwrap().to_owned();
    let public_path = format!("/a/{token}");
    assert!(response["url"].as_str().unwrap().ends_with(&public_path));
    app.put(&share)
        .acting_as(&owner)
        .await
        .assert_json_path("token", &token);
    app.get(&public_path)
        .await
        .assert_ok()
        .assert_header("cache-control", "private, no-store")
        .assert_json_path("name", "Examples")
        .assert_json_path("files.total", 1)
        .assert_json_path("files.data.0.url", public.shared_url().unwrap())
        .assert_json_missing_path("user_id");

    laravel::model::update!(public { is_deleting: true }).await?;
    app.get(&public_path)
        .await
        .assert_ok()
        .assert_json_path("files.total", 0);
    app.get(format!("{path}/files"))
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("total", 1);

    app.delete(&share).acting_as(&owner).await.assert_no_content();
    app.get(&public_path).await.assert_not_found();
    let reenabled = app.put(&share).acting_as(&owner).await;
    assert_ne!(reenabled.assert_ok().json()["token"], token);
    app.get(&public_path).await.assert_not_found();

    app.delete(&path).acting_as(&owner).await.assert_no_content();
    app.assert_database_missing("folders", json!({ "id": folder_id })).await;
    app.assert_database_missing("folder_file", json!({ "folder_id": folder_id }))
        .await;
    app.assert_database_has("stored_files", json!({ "id": private.id }))
        .await;

    Ok(())
}

#[laravel::test]
async fn tags_are_unique_per_account_and_filter_owned_files(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let outsider = User::factory().create().await?;
    let file = stored_file(&owner, "example.rs", false).await?;
    let other = stored_file(&owner, "other.txt", false).await?;
    let input = json!({ "name": "Rust" });

    let tag = app.post("/api/tags").acting_as(&owner).json(&input).await;
    let tag_id = tag.assert_created().json()["id"].as_u64().unwrap();
    app.post("/api/tags")
        .acting_as(&owner)
        .json(&input)
        .await
        .assert_invalid(&["name"]);
    app.post("/api/tags")
        .acting_as(&outsider)
        .json(&input)
        .await
        .assert_created();

    let path = format!("/api/tags/{tag_id}");
    let membership = format!("{path}/files/{}", file.id);
    app.patch(&path)
        .acting_as(&owner)
        .json(json!({ "name": "Examples" }))
        .await
        .assert_ok()
        .assert_json_path("name", "Examples");
    app.put(&membership).acting_as(&outsider).await.assert_not_found();
    app.put(&membership).acting_as(&owner).await.assert_no_content();

    app.get(format!("{path}/files"))
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("total", 1)
        .assert_json_path("data.0.id", file.id);
    app.get(format!("/api/files?tag_id={tag_id}"))
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("total", 1)
        .assert_json_path("data.0.id", file.id);

    app.delete(&membership).acting_as(&owner).await.assert_no_content();
    app.get(format!("{path}/files"))
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("total", 0);
    app.assert_database_has("stored_files", json!({ "id": other.id })).await;

    Ok(())
}

#[laravel::test]
async fn tag_search_paginates_only_matching_owned_tags(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let outsider = User::factory().create().await?;
    for index in 0..=50 {
        create!(Tag {
            user_id: owner.id,
            name: format!("Target {index:02}"),
        })
        .await?;
    }
    create!(Tag {
        user_id: owner.id,
        name: "Elsewhere",
    })
    .await?;
    create!(Tag {
        user_id: outsider.id,
        name: "Target foreign",
    })
    .await?;

    let first = app.get("/library/tags?q=target").acting_as(&owner).await;
    first
        .assert_ok()
        .assert_json_path("total", 51)
        .assert_json_count_at("data", 50)
        .assert_json_path("data.0.name", "Target 00");
    let json = first.json();
    let next = json["next_page_url"].as_str().unwrap();
    assert!(next.contains("q=target"));
    app.get(next)
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_count_at("data", 1)
        .assert_json_path("data.0.name", "Target 50");

    Ok(())
}

async fn stored_file(user: &User, name: &str, is_public: bool) -> laravel::Result<StoredFile> {
    create!(StoredFile {
        user_id: user.id,
        identifier: laravel::str::uuid().simple().to_string(),
        storage_key: laravel::str::uuid().simple().to_string(),
        name,
        mime_type: "text/plain",
        size: 12_u64,
        is_public,
    })
    .await
}
