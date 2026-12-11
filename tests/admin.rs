use app::models::User;
use laravel::hash;
use laravel::model::update;
use laravel::testing::prelude::*;

#[laravel::test]
async fn user_administration_requires_an_administrator_session(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;

    app.get("/admin/users")
        .header("Accept", "application/json")
        .await
        .assert_unauthorized();
    app.post("/admin/users")
        .acting_as(&user)
        .json(json!({}))
        .await
        .assert_forbidden();
    app.get(format!("/admin/users/{}", user.id))
        .acting_as(&user)
        .header("Accept", "application/json")
        .await
        .assert_forbidden();

    Ok(())
}

#[laravel::test]
async fn administrator_can_provision_an_account_and_find_it_by_email(app: Application) -> laravel::Result<()> {
    let mut admin = User::factory().create().await?;
    update!(admin { is_admin: true }).await?;

    app.post("/admin/users")
        .acting_as(&admin)
        .json(json!({
            "name": "New User",
            "email": "New.User@Example.com",
            "password": "Long passphrase for tests",
            "quota_bytes": 4096,
            "is_admin": true
        }))
        .await
        .assert_created()
        .assert_json_path("email", "new.user@example.com")
        .assert_json_path("quota_bytes", 4096)
        .assert_json_path("is_admin", false)
        .assert_json_missing_path("password");

    let stored = User::first_where(User::email.eq("new.user@example.com"))
        .await?
        .expect("the account was provisioned");
    assert!(hash::check("Long passphrase for tests", &stored.password).await);

    app.get("/admin/users?search=new.user")
        .acting_as(&admin)
        .header("Accept", "application/json")
        .await
        .assert_ok()
        .assert_json_path("total", 1)
        .assert_json_path("data.0.id", stored.id);

    Ok(())
}

#[laravel::test]
async fn administrator_updates_only_submitted_metadata_and_can_clear_a_quota(app: Application) -> laravel::Result<()> {
    let mut admin = User::factory().create().await?;
    update!(admin { is_admin: true }).await?;
    let mut user = User::factory().create().await?;
    update!(user { quota_bytes: 4096 }).await?;
    let uri = format!("/admin/users/{}", user.id);

    app.patch(&uri)
        .acting_as(&admin)
        .json(json!({"name": "Updated Name", "email": "unrelated@example.com"}))
        .await
        .assert_ok()
        .assert_json_path("name", "Updated Name")
        .assert_json_path("email", &user.email)
        .assert_json_path("quota_bytes", 4096);
    app.patch(&uri)
        .acting_as(&admin)
        .json(json!({"quota_bytes": null}))
        .await
        .assert_ok()
        .assert_json_path("quota_bytes", serde_json::Value::Null);

    let stored = User::find_or_fail(user.id).await?;
    assert_eq!(stored.name, "Updated Name");
    assert_eq!(stored.quota_bytes, None);

    Ok(())
}

#[laravel::test]
async fn administrator_receives_validation_errors_for_invalid_account_details(app: Application) -> laravel::Result<()> {
    let mut admin = User::factory().create().await?;
    update!(admin { is_admin: true }).await?;

    app.post("/admin/users")
        .acting_as(&admin)
        .json(json!({
            "name": "New User",
            "email": admin.email,
            "password": "too short",
            "quota_bytes": -1
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["email", "password", "quota_bytes"]);

    Ok(())
}
