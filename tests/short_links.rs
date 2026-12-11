use app::models::User;
use laravel::testing::prelude::*;
use laravel::time::Timestamp;

#[laravel::test]
async fn a_short_link_can_be_created_updated_and_deleted(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let response = app
        .post("/api/short-links")
        .acting_as(&owner)
        .header("host", "upload.example.test")
        .json(json!({ "destination": "https://bücher.example/café?q=rust#docs" }))
        .await;
    response
        .assert_created()
        .assert_json_path("destination", "https://xn--bcher-kva.example/caf%C3%A9?q=rust#docs")
        .assert_json_missing_path("user_id");

    let created = response.json();
    let id = created["id"].as_u64().unwrap();
    let identifier = created["identifier"].as_str().unwrap();
    assert_eq!(identifier.len(), 12);
    let app_url = &laravel::config().app.url;
    response.assert_json_path("url", format!("{}/l/{identifier}", app_url.trim_end_matches('/')));

    let short_path = format!("/l/{identifier}");
    app.get(&short_path)
        .await
        .assert_status(302)
        .assert_header("location", "https://xn--bcher-kva.example/caf%C3%A9?q=rust#docs")
        .assert_header("cache-control", "no-store");

    let resource_path = format!("/api/short-links/{id}");
    app.patch(&resource_path)
        .acting_as(&owner)
        .json(json!({ "destination": "http://example.test/updated" }))
        .await
        .assert_ok()
        .assert_json_path("identifier", identifier);
    app.get(&resource_path)
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("destination", "http://example.test/updated");
    app.get(&short_path)
        .await
        .assert_redirect_to("http://example.test/updated");

    app.delete(&resource_path).acting_as(&owner).await.assert_no_content();
    app.get(&short_path).await.assert_not_found();

    Ok(())
}

#[laravel::test]
async fn short_link_management_is_scoped_to_the_owner(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let response = app
        .post("/api/short-links")
        .acting_as(&owner)
        .json(json!({ "destination": "https://example.test/a", "identifier": "project-docs" }))
        .await;
    let id = response.assert_created().json()["id"].as_u64().unwrap();
    let path = format!("/api/short-links/{id}");

    app.get(&path).await.assert_unauthorized();
    app.get(&path).acting_as(&other).await.assert_not_found();
    app.patch(&path)
        .acting_as(&other)
        .json(json!({ "destination": "https://example.test/b" }))
        .await
        .assert_not_found();
    app.delete(&path).acting_as(&other).await.assert_not_found();
    app.get("/api/short-links")
        .acting_as(&other)
        .await
        .assert_ok()
        .assert_json_path("data", json!([]));
    app.get("/api/short-links")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("data.0.id", id);
    app.get("/l/project-docs")
        .await
        .assert_redirect_to("https://example.test/a");

    Ok(())
}

#[laravel::test]
async fn an_expired_short_link_stops_redirecting_until_its_expiration_is_cleared(
    app: Application,
) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    app.travel_to("2030-01-01T00:00:00Z".parse::<Timestamp>()?);
    let response = app
        .post("/api/short-links")
        .acting_as(&owner)
        .json(json!({
            "destination": "https://example.test/initial",
            "identifier": "temporary",
            "expires_at": "2030-01-01T01:00:00Z",
        }))
        .await;
    let id = response.assert_created().json()["id"].as_u64().unwrap();
    let path = format!("/api/short-links/{id}");

    app.patch(&path)
        .acting_as(&owner)
        .json(json!({ "destination": "https://example.test/updates" }))
        .await
        .assert_ok()
        .assert_json_path("expires_at", "2030-01-01T01:00:00Z");
    app.get("/l/temporary")
        .await
        .assert_redirect_to("https://example.test/updates");

    app.travel(1.hours());
    app.get("/l/temporary").await.assert_not_found();
    app.patch(&path)
        .acting_as(&owner)
        .json(json!({ "expires_at": null }))
        .await
        .assert_ok()
        .assert_json_path("expires_at", serde_json::Value::Null);
    app.get("/l/temporary")
        .await
        .assert_redirect_to("https://example.test/updates");

    Ok(())
}

#[laravel::test]
async fn short_links_reject_invalid_destinations_and_conflicting_aliases(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    for destination in [
        "javascript:alert(1)",
        "//example.test",
        "https://example.test\nX-Fake: test",
    ] {
        app.post("/api/short-links")
            .acting_as(&owner)
            .json(json!({ "destination": destination }))
            .await
            .assert_unprocessable()
            .assert_invalid(&["destination"]);
    }

    app.post("/api/short-links")
        .acting_as(&owner)
        .json(json!({ "destination": "https://example.test/one", "identifier": "x/y-z" }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["identifier"]);

    app.post("/api/short-links")
        .acting_as(&owner)
        .json(json!({ "destination": "https://example.test/one", "identifier": "example" }))
        .await
        .assert_created();
    app.post("/api/short-links")
        .acting_as(&owner)
        .json(json!({ "destination": "https://example.test/two", "identifier": "example" }))
        .await
        .assert_status(409);
    app.get("/l/example")
        .await
        .assert_redirect_to("https://example.test/one");

    Ok(())
}
