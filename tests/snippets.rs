mod support;
use support::Queries;

use app::models::{Snippet, User};
use laravel::model::{create, update};
use laravel::testing::prelude::*;

#[laravel::test(app = with_default_theme)]
async fn snippets_are_private_until_shared(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let other_user = User::factory().create().await?;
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
        .assert_json_path("raw_url", json!(null))
        .assert_json_path("content", content)
        .json();
    let identifier = snippet["identifier"].as_str().unwrap();
    let api_path = format!("/api/snippets/{}", snippet["id"]);
    let share_path = format!("/s/{identifier}");
    let highlight_path = format!("{share_path}/highlight");
    let raw_path = format!("{share_path}/raw");
    let preview_url = snippet["preview_url"].as_str().unwrap();
    assert!(preview_url.ends_with(&share_path));

    app.get(&share_path).await.assert_not_found();
    app.get(&share_path).acting_as(&other_user).await.assert_not_found();
    app.get(&highlight_path).await.assert_not_found();
    app.get(&highlight_path).acting_as(&other_user).await.assert_not_found();
    app.get(&highlight_path).acting_as(&owner).await.assert_ok();
    app.get(&raw_path).await.assert_not_found();
    app.get(&raw_path).acting_as(&other_user).await.assert_not_found();
    let private_raw = app.get(&raw_path).acting_as(&owner).await;
    private_raw
        .assert_ok()
        .assert_header("cache-control", "no-store")
        .assert_header("content-type", "text/plain; charset=utf-8");
    assert_eq!(private_raw.text(), content);

    app.get(&share_path)
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_header("cache-control", "no-store")
        .assert_see_html("<span class=\"badge\">Private</span>")
        .assert_see_html(&format!("data-url=\"{highlight_path}\""))
        .assert_dont_see_html("<span style=")
        .assert_see_html("data-theme=\"Catppuccin Macchiato\"")
        .assert_dont_see("Copy link")
        .assert_see_html("id=\"copy-snippet-code\"")
        .assert_see_html("<script defer src=\"/s/assets/copy.js\"></script>")
        .assert_see_html(&format!("href=\"{raw_path}\">Raw</a>"));

    app.patch(&api_path)
        .acting_as(&owner)
        .json(json!({ "is_public": true }))
        .await
        .assert_ok()
        .assert_json_path("is_public", true)
        .assert_json_path("url", preview_url)
        .assert_json_path("content", content);

    app.get(&share_path)
        .await
        .assert_ok()
        .assert_header("cache-control", "no-store")
        .assert_header_contains("content-security-policy", "font-src 'self'")
        .assert_header_contains("content-security-policy", "connect-src 'self'")
        .assert_see_html("<meta name=\"color-scheme\" content=\"dark\">")
        .assert_see_html("<span class=\"badge badge-public\">Public</span>")
        .assert_see_html(&format!("href=\"{raw_path}\">Raw</a>"))
        .assert_dont_see("Copy link")
        .assert_dont_see_html("id=\"snippet-link\"")
        .assert_see_html("commandfor=\"snippet-code\"")
        .assert_see_html("id=\"copy-snippet-code\"")
        .assert_see_html("aria-label=\"Copy snippet\"")
        .assert_see_html("<script defer src=\"/s/assets/copy.js\"></script>")
        .assert_see_html("data-theme=\"Catppuccin Macchiato\"")
        .assert_see_html("src=\"/s/assets/highlight.js\"")
        .assert_see_html(&format!("data-url=\"{highlight_path}\""))
        .assert_see_html("<code id=\"snippet-code\">\n \tconst name: string = ")
        .assert_dont_see_html("<span style=")
        .assert_see_html("&lt;b&gt;Example")
        .assert_dont_see_html("<b>Example</b>")
        .assert_dont_see_html("<b>snippet</b>");

    let highlighted = app
        .get(&highlight_path)
        .await
        .assert_ok()
        .assert_header("cache-control", "no-store")
        .assert_header_contains("content-type", "application/json")
        .json();
    let markup = highlighted.as_str().unwrap();
    assert!(markup.contains("<span style="));
    assert!(markup.contains("&lt;b&gt;snippet"));
    assert!(!markup.contains("<b>snippet</b>"));

    for path in ["/s/assets/copy.js", "/s/assets/highlight.js"] {
        app.get(path)
            .await
            .assert_ok()
            .assert_header("content-type", "text/javascript; charset=utf-8");
    }

    let raw = app.get(&raw_path).await;
    raw.assert_ok()
        .assert_header("content-type", "text/plain; charset=utf-8");
    assert_eq!(raw.text(), content);

    app.get(format!("{share_path}?theme=Dracula"))
        .await
        .assert_ok()
        .assert_see_html("data-theme=\"Catppuccin Macchiato\"");
    app.get("/snippet-themes").await.assert_not_found();

    app.patch(&api_path)
        .acting_as(&owner)
        .json(json!({ "is_public": false }))
        .await
        .assert_ok();
    app.get(&share_path).await.assert_not_found();
    app.get(&highlight_path).await.assert_not_found();
    app.get(&raw_path).await.assert_not_found();

    Ok(())
}

fn with_default_theme() -> Application {
    app::testing::configure()
        .with_env("RUSTBUCKET_SNIPPET_THEME", "")
        .create()
}

#[laravel::test]
async fn plain_text_and_long_lines_skip_highlighting(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    for (language, content) in [
        ("text", "<script>example</script>".to_owned()),
        ("rust", "x".repeat(4097)),
    ] {
        create!(Snippet {
            user_id: owner.id,
            identifier: language,
            title: "Plain source",
            language,
            content,
            is_public: true,
        })
        .await?;

        app.get(format!("/s/{language}"))
            .await
            .assert_ok()
            .assert_dont_see_html("/s/assets/highlight.js")
            .assert_dont_see_html("<script>example</script>");
        app.get(format!("/s/{language}/highlight")).await.assert_no_content();
    }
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

    let queries = Queries::listen();
    app.get("/api/snippets")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("data.0.title", "Notes")
        .assert_json_path("data.0.preview_url", created["preview_url"].clone())
        .assert_json_missing_path("data.0.content");
    {
        let queries = queries.take();
        let listing = queries
            .iter()
            .find(|query| query.contains("from snippets ") && query.contains("order by"))
            .unwrap();
        assert!(!listing.contains('*') && !listing.contains("content"), "{listing}");
    }

    app.get(&path)
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("content", "Notes for another day");

    app.delete(&path).acting_as(&owner).await.assert_no_content();
    app.get(&path).acting_as(&owner).await.assert_not_found();

    Ok(())
}

#[laravel::test]
async fn account_cleanup_disables_existing_snippet_urls(app: Application) -> laravel::Result<()> {
    let mut owner = User::factory().create().await?;
    for (identifier, is_public) in [("public-notes", true), ("private-notes", false)] {
        create!(Snippet {
            user_id: owner.id,
            identifier,
            title: "Notes",
            content: "Account notes",
            is_public,
        })
        .await?;
    }

    app.get("/s/public-notes").await.assert_ok();
    app.get("/s/public-notes/raw").await.assert_ok();
    app.get("/s/private-notes").acting_as(&owner).await.assert_ok();
    update!(owner { is_deleting: true }).await?;

    app.get("/s/public-notes").await.assert_not_found();
    app.get("/s/public-notes/highlight").await.assert_not_found();
    app.get("/s/public-notes/raw").await.assert_not_found();
    app.get("/s/private-notes").acting_as(&owner).await.assert_not_found();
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
