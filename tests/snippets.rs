use app::models::User;
use laravel::testing::prelude::*;

#[laravel::test]
async fn snippets_are_private_until_shared(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let content = "\n \tconst name: string = '<b>snippet</b>';\r\n  \n";
    let snippet = app
        .post("/api/snippets")
        .acting_as(&owner)
        .json(json!({
            "title": "<b>Example</b>",
            "language": "ts",
            "content": content,
        }))
        .await
        .assert_created()
        .assert_json_path("language", "typescript")
        .assert_json_path("is_public", false)
        .assert_json_path("url", json!(null))
        .assert_json_path("content", content)
        .json();
    let identifier = snippet["identifier"].as_str().unwrap();
    let api_path = format!("/api/snippets/{}", snippet["id"]);
    let share_path = format!("/s/{identifier}");
    let raw_path = format!("{share_path}/raw");

    app.get(&share_path).await.assert_not_found();
    app.get(&raw_path).await.assert_not_found();

    app.patch(&api_path)
        .acting_as(&owner)
        .json(json!({ "is_public": true }))
        .await
        .assert_ok()
        .assert_json_path("is_public", true)
        .assert_json_path("content", content);

    app.get(&share_path)
        .await
        .assert_ok()
        .assert_header("cache-control", "no-store")
        .assert_see_html("<span style=")
        .assert_see_html("&lt;b&gt;Example")
        .assert_dont_see_html("<b>Example</b>")
        .assert_dont_see_html("<b>snippet</b>");

    let raw = app.get(&raw_path).await;
    raw.assert_ok()
        .assert_header("content-type", "text/plain; charset=utf-8");
    assert_eq!(raw.text(), content);

    app.patch(&api_path)
        .acting_as(&owner)
        .json(json!({ "is_public": false }))
        .await
        .assert_ok();
    app.get(&share_path).await.assert_not_found();
    app.get(&raw_path).await.assert_not_found();

    Ok(())
}

#[laravel::test]
async fn only_the_owner_can_manage_a_snippet(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let other_user = User::factory().create().await?;
    let input = json!({ "title": "Notes", "content": "Notes for another day" });

    app.post("/api/snippets")
        .json(input.clone())
        .await
        .assert_unauthorized();

    let created = app
        .post("/api/snippets")
        .acting_as(&owner)
        .json(input)
        .await
        .assert_created()
        .assert_json_path("language", "text")
        .json();
    let path = format!("/api/snippets/{}", created["id"]);

    app.get(&path).acting_as(&other_user).await.assert_not_found();
    app.patch(&path)
        .acting_as(&other_user)
        .json(json!({ "title": "Changed" }))
        .await
        .assert_not_found();
    app.delete(&path).acting_as(&other_user).await.assert_not_found();

    app.get("/api/snippets")
        .acting_as(&other_user)
        .await
        .assert_ok()
        .assert_json_count_at("data", 0);
    app.get("/api/snippets")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("data.0.title", "Notes")
        .assert_json_missing_path("data.0.content");

    app.delete(&path).acting_as(&owner).await.assert_no_content();
    app.get(&path).acting_as(&owner).await.assert_not_found();

    Ok(())
}

#[laravel::test]
async fn snippets_validate_language_and_source(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    app.post("/api/snippets")
        .acting_as(&owner)
        .json(json!({
            "title": "Example",
            "language": "unknown-language",
            "content": "",
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["language", "content"]);

    let catalog = app
        .get("/api/snippets/languages")
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    let languages = catalog.as_array().unwrap();
    for token in ["rust", "typescript", "svelte", "text"] {
        assert!(languages.iter().any(|language| language["token"] == token));
    }

    Ok(())
}
