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
        .await
        .assert_status(409)
        .assert_header("X-Inertia-Location", &docs_url);
    app.get("/docs")
        .with_cookies_from(&signed_in)
        .await
        .assert_ok()
        .assert_see_html("id=\"api-reference\"");

    Ok(())
}
