use laravel::testing::prelude::*;

#[laravel::test]
async fn documentation_and_scalar_assets_are_served_from_the_application(app: Application) {
    app.get("/docs")
        .await
        .assert_ok()
        .assert_see_html("src=\"/docs/scalar.js\"")
        .assert_see_html("id=\"api-reference\"")
        .assert_dont_see("/docs/reference.js")
        .assert_header("x-content-type-options", "nosniff");
    app.get("/docs/openapi.yaml")
        .await
        .assert_ok()
        .assert_header("content-type", "application/yaml; charset=utf-8")
        .assert_see("/api/uploads")
        .assert_see("/api/short-links")
        .assert_see("/user/passkeys");
    app.get("/docs/scalar.js")
        .header("accept-encoding", "br, gzip")
        .await
        .assert_ok()
        .assert_header("content-encoding", "gzip")
        .assert_header("vary", "Accept-Encoding");
    app.get("/docs/scalar.js")
        .header("accept-encoding", "gzip;q=0")
        .await
        .assert_ok()
        .assert_see("window.Scalar");
}
