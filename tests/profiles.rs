use app::models::User;
use laravel::testing::prelude::*;

#[laravel::test]
async fn authenticated_users_can_update_only_their_own_profile(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;
    let other = User::factory().create().await?;

    app.patch("/user")
        .json(json!({ "name": "New name" }))
        .await
        .assert_unauthorized();

    app.patch("/user")
        .acting_as(&user)
        .json(json!({ "name": "New name", "id": other.id, "is_admin": true }))
        .await
        .assert_ok()
        .assert_json_path("name", "New name")
        .assert_json_path("email", &user.email)
        .assert_json_path("is_admin", false);

    let saved = User::find_or_fail(user.id).await?;
    assert_eq!(saved.name, "New name");
    assert_eq!(saved.email, user.email);
    assert_eq!(saved.email_verified_at, user.email_verified_at);
    assert_eq!(User::find_or_fail(other.id).await?.name, other.name);

    Ok(())
}

#[laravel::test]
async fn profile_rejects_bad_names_and_emails_and_duplicate_addresses(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;
    let other = User::factory().create().await?;

    app.patch("/user")
        .acting_as(&user)
        .json(json!({ "name": "", "email": "invalid" }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["name", "email"]);

    app.patch("/user")
        .acting_as(&user)
        .json(json!({ "email": other.email.to_uppercase() }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["email"]);

    assert_eq!(User::find_or_fail(user.id).await?.email, user.email);
    Ok(())
}

#[laravel::test]
async fn changing_email_requires_recent_authentication_and_resets_verification(
    app: Application,
) -> laravel::Result<()> {
    let user = User::factory().create().await?;
    let change = json!({ "email": "NEW.ADDRESS@example.com" });
    let login = app
        .post("/login")
        .json(json!({ "email": &user.email, "password": "password" }))
        .await;
    login.assert_ok();

    app.travel(16.minutes());
    app.patch("/user")
        .with_cookies_from(&login)
        .json(&change)
        .await
        .assert_status(423);
    assert_eq!(User::find_or_fail(user.id).await?.email, user.email);

    app.patch("/user")
        .with_cookies_from(&login)
        .json(json!({ "email": &user.email, "name": "Saved name" }))
        .await
        .assert_ok();
    assert_eq!(
        User::find_or_fail(user.id).await?.email_verified_at,
        user.email_verified_at
    );

    let confirmation = app
        .post("/user/password-confirmation")
        .with_cookies_from(&login)
        .json(json!({ "password": "password" }))
        .await;
    confirmation.assert_no_content();

    app.patch("/user")
        .with_cookies_from(&confirmation)
        .json(change)
        .await
        .assert_ok()
        .assert_json_path("email", "new.address@example.com");

    let saved = User::find_or_fail(user.id).await?;
    assert_eq!(saved.email, "new.address@example.com");
    assert_eq!(saved.name, "Saved name");
    assert!(saved.email_verified_at.is_none());
    Ok(())
}
