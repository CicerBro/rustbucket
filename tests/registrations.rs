use app::models::{InstanceSetting, User};
use laravel::model::update;
use laravel::testing::prelude::*;

#[laravel::test]
async fn registration_requires_an_administrator_to_open_it(app: Application) -> laravel::Result<()> {
    app.get("/register").await.assert_not_found();
    app.post("/register")
        .json(json!({ "name": "New User", "email": "new@example.com", "password": "Long passphrase for tests" }))
        .await
        .assert_not_found();
    let mut settings = InstanceSetting::find_or_fail(InstanceSetting::ID).await?;
    update!(settings {
        registration_open: true
    })
    .await?;
    app.get("/register").await.assert_not_found();
    app.post("/register")
        .json(json!({ "name": "New User", "email": "new@example.com", "password": "Long passphrase for tests" }))
        .await
        .assert_not_found();
    let user = User::factory().create().await?;
    app.patch("/admin/settings")
        .acting_as(&user)
        .json(json!({ "registration_open": true }))
        .await
        .assert_forbidden();
    app.assert_database_count("users", 1).await;

    Ok(())
}

#[laravel::test]
async fn open_registration_creates_a_regular_user_and_signs_them_in(app: Application) -> laravel::Result<()> {
    let mut admin = User::factory().create().await?;
    update!(admin { is_admin: true }).await?;
    app.patch("/admin/settings")
        .acting_as(&admin)
        .json(json!({ "registration_open": true }))
        .await
        .assert_ok();

    app.get("/register")
        .await
        .assert_ok()
        .assert_inertia()
        .component("Auth/Register");
    app.post("/register")
        .json(json!({ "name": "New User", "email": "new@example.com", "password": "short" }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["password"]);

    let registration = app
        .post("/register")
        .header("X-Inertia", "true")
        .form([
            ("name", "New User"),
            ("email", "NEW@example.com"),
            ("password", "Long passphrase for tests"),
            ("is_admin", "true"),
            ("quota_bytes", "12345"),
        ])
        .await;
    let user = User::query()
        .filter(User::email.eq("new@example.com"))
        .first_or_fail()
        .await?;
    registration
        .assert_redirect_to(laravel::url::to("/dashboard"))
        .assert_authenticated_as(&user);
    assert_eq!(user.name, "New User");
    assert!(!user.is_admin);
    assert!(user.quota_bytes.is_none());
    assert!(user.last_signed_in_at.is_some());
    assert!(laravel::hash::check("Long passphrase for tests", &user.password).await);

    app.get("/register")
        .with_cookies_from(&registration)
        .await
        .assert_redirect_to(laravel::url::to("/dashboard"));

    Ok(())
}
