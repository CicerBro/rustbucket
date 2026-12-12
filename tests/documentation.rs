use app::models::User;
use laravel::testing::prelude::*;

#[laravel::test]
async fn documentation_and_its_assets_redirect_guests_to_login(app: Application) {
    let login_url = laravel::url::to("/login");

    for path in ["/docs", "/docs/openapi.yaml", "/docs/scalar.js"] {
        app.get(path).await.assert_redirect_to(&login_url);
    }
}

#[laravel::test]
async fn signed_in_users_can_access_documentation_and_its_assets(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;

    app.get("/docs")
        .acting_as(&user)
        .await
        .assert_ok()
        .assert_see_html("src=\"/docs/scalar.js\"")
        .assert_see_html("id=\"api-reference\"")
        .assert_dont_see("/docs/reference.js")
        .assert_header("x-content-type-options", "nosniff")
        .assert_header("cache-control", "private, no-store");
    app.get("/docs/openapi.yaml")
        .acting_as(&user)
        .await
        .assert_ok()
        .assert_header("cache-control", "private, no-store")
        .assert_header("content-type", "application/yaml; charset=utf-8")
        .assert_see("/api/uploads")
        .assert_see("/api/short-links")
        .assert_see("/user/passkeys");
    app.get("/docs/scalar.js")
        .acting_as(&user)
        .header("accept-encoding", "br, gzip")
        .await
        .assert_ok()
        .assert_header("content-encoding", "gzip")
        .assert_header("cache-control", "private, no-store")
        .assert_header("vary", "Accept-Encoding");
    app.get("/docs/scalar.js")
        .acting_as(&user)
        .header("accept-encoding", "gzip;q=0")
        .await
        .assert_ok()
        .assert_see("window.Scalar");

    Ok(())
}

#[laravel::test]
async fn an_inertia_login_can_return_to_the_standalone_documentation(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;
    let version = app.get("/login").await.assert_inertia().page().version.clone();
    let docs_url = laravel::url::to("/docs");
    let guest = app.get("/docs").await;
    let signed_in = app
        .post("/login")
        .with_cookies_from(&guest)
        .header("X-Inertia", "true")
        .form([("email", user.email.as_str()), ("password", "password")])
        .await;
    signed_in.assert_redirect_to(&docs_url);

    app.get("/docs")
        .with_cookies_from(&signed_in)
        .header("X-Inertia", "true")
        .header("X-Inertia-Version", &version)
        .await
        .assert_status(409)
        .assert_header("cache-control", "private, no-store")
        .assert_header("X-Inertia-Location", "/docs");
    app.get("/docs")
        .with_cookies_from(&signed_in)
        .await
        .assert_ok()
        .assert_see_html("id=\"api-reference\"");

    Ok(())
}

#[laravel::test]
async fn openapi_matches_registered_api_routes_and_upload_contract(app: Application) {
    use std::collections::BTreeSet;

    let spec: serde_json::Value = serde_saphyr::from_str(include_str!("../resources/docs/openapi.yaml")).unwrap();
    assert_eq!(spec["info"]["version"], env!("CARGO_PKG_VERSION"));
    let paths = spec["paths"].as_object().unwrap();
    let mut registered = BTreeSet::new();
    for route in app
        .routes()
        .iter()
        .filter(|route| route.uri.starts_with("/api/") && route.uri != "/api/{fallback}")
    {
        for method in route.methods.iter().filter(|method| *method != "HEAD") {
            registered.insert((route.uri.as_str(), method.to_lowercase()));
        }
    }
    let mut documented = BTreeSet::new();
    for (path, operations) in paths.iter().filter(|(path, _)| path.starts_with("/api/")) {
        for (method, operation) in operations.as_object().unwrap() {
            if method == "parameters" {
                continue;
            }
            assert!(operation["operationId"].is_string(), "{method} {path}");
            assert!(operation["responses"].is_object(), "{method} {path}");
            documented.insert((path.as_str(), method.clone()));
        }
    }
    assert_eq!(registered, documented);

    for (path, name) in [
        ("/api/files", "unfiled"),
        ("/api/files", "exclude_folder_id"),
        ("/api/folders", "q"),
        ("/api/tags", "q"),
        ("/user/api-keys", "paginated"),
        ("/user/api-keys", "cursor"),
    ] {
        let parameters = paths[path]["get"]["parameters"].as_array().unwrap();
        assert!(
            parameters.iter().any(|p| p["name"] == name && p["in"] == "query"),
            "{path} {name}"
        );
    }
    for (path, method) in [
        ("/api/uploads/{id}/chunks/{index}", "put"),
        ("/api/uploads/{id}/completion", "post"),
    ] {
        assert_eq!(
            paths[path][method]["responses"]["429"]["$ref"],
            "#/components/responses/Throttled"
        );
    }
    assert_eq!(
        spec["components"]["responses"]["Throttled"]["headers"]["Retry-After"]["$ref"],
        "#/components/headers/RetryAfter"
    );
    assert_eq!(spec["components"]["headers"]["RetryAfter"]["schema"]["type"], "integer");
}
