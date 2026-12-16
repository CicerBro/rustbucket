#[path = "authentication/credential_lists.rs"]
mod credential_lists;
mod support;

use app::models::{ApiKey, Passkey as StoredPasskey, PasskeyChallenge, User};
use laravel::model::update;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use passkey::authenticator::{Authenticator, UiHint, UserCheck, UserValidationMethod};
use passkey::client::{Client, DefaultClientData};
use passkey::crypto::rust_crypto::RustCryptoBackend;
use passkey::types::Passkey;
use passkey::types::ctap2::{Aaguid, Ctap2Error};
use totp_rs::Totp;

#[laravel::test]
async fn console_bootstraps_an_administrator_with_a_hashed_password(app: Application) -> laravel::Result<()> {
    let password = "correct horse battery staple";
    app.command("app:user:create")
        .expects_question("Name", "Initial Admin")
        .expects_question("Email address", "ADMIN@example.com")
        .expects_password("Password", password)
        .expects_password("Confirm password", password)
        .await
        .assert_successful();
    let admin = User::query()
        .filter(User::email.eq("admin@example.com"))
        .first()
        .await?
        .expect("administrator was created");
    assert!(admin.is_admin);
    assert!(laravel::hash::check(password, &admin.password).await);

    for (command, email, is_admin) in [
        ("app:user:create", "member@example.com", false),
        ("app:user:create --admin", "another.admin@example.com", true),
    ] {
        app.command(command)
            .expects_question("Name", "Next account")
            .expects_question("Email address", email)
            .expects_password("Password", password)
            .expects_password("Confirm password", password)
            .await
            .assert_successful();
        let account = User::query().filter(User::email.eq(email)).first_or_fail().await?;
        assert_eq!(account.is_admin, is_admin);
    }

    Ok(())
}

#[laravel::test]
async fn password_login_regenerates_the_session_and_logout_ends_it(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;
    let guest = app.get("/user").header("accept", "application/json").await;
    guest.assert_unauthorized();

    app.post("/login")
        .with_cookies_from(&guest)
        .json(json!({ "email": user.email, "password": "wrong", "remember": true }))
        .await
        .assert_unprocessable()
        .assert_cookie_missing("remember_web")
        .assert_guest();
    assert!(User::find_or_fail(user.id).await?.last_signed_in_at.is_none());

    let logged_in = app
        .post("/login")
        .with_cookies_from(&guest)
        .json(json!({ "email": user.email.to_uppercase(), "password": "password", "remember": false }))
        .await;
    logged_in
        .assert_ok()
        .assert_cookie_missing("remember_web")
        .assert_authenticated_as(&user)
        .assert_json_path("id", user.id);
    assert!(logged_in.json().get("password").is_none());
    assert!(logged_in.json().get("last_signed_in_at").is_none());
    let stored = User::find_or_fail(user.id).await?;
    assert!(stored.last_signed_in_at.is_some());
    assert_eq!(stored.updated_at, user.updated_at);

    app.get("/user")
        .with_cookies_from(&guest)
        .header("accept", "application/json")
        .await
        .assert_unauthorized();
    app.get("/user")
        .with_cookies_from(&logged_in)
        .await
        .assert_ok()
        .assert_json_path("id", user.id);

    let signed_out = app.post("/logout").with_cookies_from(&logged_in).await;
    signed_out.assert_no_content().assert_guest();
    app.get("/user")
        .with_cookies_from(&logged_in)
        .header("accept", "application/json")
        .await
        .assert_unauthorized();

    Ok(())
}

#[laravel::test]
async fn remembered_sign_in_restores_access_without_recent_confirmation_until_logout(
    app: Application,
) -> laravel::Result<()> {
    let user = User::factory().create().await?;
    let login = app
        .post("/login")
        .header("X-Inertia", "true")
        .json(json!({ "email": user.email, "password": "password", "remember": true }))
        .await;
    login.assert_redirect().assert_authenticated_as(&user);
    let cookie = login.cookie("remember_web").expect("remember cookie after sign-in");

    let restored = app.get("/user").cookie("remember_web", &cookie).await;
    restored.assert_ok().assert_json_path("id", user.id);
    app.post("/user/two-factor-authentication")
        .with_cookies_from(&restored)
        .json(json!({}))
        .await
        .assert_status(423);

    app.post("/logout")
        .with_cookies_from(&login)
        .await
        .assert_no_content()
        .assert_cookie_expired("remember_web");
    app.get("/user")
        .cookie("remember_web", cookie)
        .header("Accept", "application/json")
        .await
        .assert_unauthorized();

    Ok(())
}

#[laravel::test]
async fn deleting_accounts_cannot_sign_in_or_reuse_existing_sessions_and_api_keys(
    app: Application,
) -> laravel::Result<()> {
    let mut user = User::factory().create().await?;
    let session = login(&app, &user).await;
    let key = app
        .post("/user/api-keys")
        .with_cookies_from(&session)
        .json(json!({"name":"desktop"}))
        .await
        .assert_created()
        .json();
    let token = key["token"].as_str().unwrap();
    app.get("/api/files").token(token).await.assert_ok();

    update!(user { is_deleting: true }).await?;
    app.get("/user")
        .with_cookies_from(&session)
        .header("Accept", "application/json")
        .await
        .assert_unauthorized();
    app.get("/api/files").token(token).await.assert_unauthorized();
    app.post("/login")
        .json(json!({"email":user.email,"password":"password"}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["email"])
        .assert_guest();
    Ok(())
}

#[laravel::test]
async fn api_keys_authenticate_only_their_owner_and_can_be_revoked(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let session = login(&app, &owner).await;
    let issued = app
        .post("/user/api-keys")
        .with_cookies_from(&session)
        .json(json!({ "name": "ShareX", "expires_in_days": 7 }))
        .await;
    issued.assert_created().assert_header("cache-control", "no-store");
    let payload = issued.json();
    let token = payload["token"].as_str().expect("a newly issued key exposes its token");
    let id = payload["api_key"]["id"].as_u64().expect("expected key ID");
    let key = ApiKey::query().find(id).await?.expect("key must be stored");
    assert_eq!(key.user_id, owner.id);
    assert_eq!(key.token_hash, ApiKey::hash_token(token));
    assert_ne!(key.token_hash, token);

    app.get("/api/files").token(token).await.assert_ok();
    app.get("/api/files")
        .with_cookies_from(&session)
        .await
        .assert_unauthorized();
    app.get("/user/api-keys")
        .header("accept", "application/json")
        .token(token)
        .await
        .assert_unauthorized();
    let listed = app.get("/user/api-keys").with_cookies_from(&session).await;
    listed.assert_ok().assert_json_path("0.id", id);
    assert!(listed.json()[0].get("token").is_none());
    assert!(listed.json()[0].get("token_hash").is_none());

    app.delete(format!("/user/api-keys/{id}"))
        .acting_as(&other)
        .await
        .assert_not_found();
    app.delete(format!("/user/api-keys/{id}"))
        .with_cookies_from(&session)
        .await
        .assert_no_content();
    app.get("/api/files").token(token).await.assert_unauthorized();

    Ok(())
}

#[laravel::test]
async fn issuing_tokens_requires_recent_authentication_and_tokens_expire(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;
    app.post("/user/api-keys")
        .acting_as(&user)
        .json(json!({ "name": "CLI" }))
        .await
        .assert_status(423);
    app.post("/user/password-confirmation")
        .acting_as(&user)
        .json(json!({ "password": "wrong" }))
        .await
        .assert_unprocessable();

    let confirmation = app
        .post("/user/password-confirmation")
        .acting_as(&user)
        .json(json!({ "password": "password" }))
        .await;
    confirmation.assert_no_content();
    let response = app
        .post("/user/api-keys")
        .with_cookies_from(&confirmation)
        .acting_as(&user)
        .json(json!({ "name": "CLI", "expires_in_days": 1 }))
        .await;
    response.assert_created();
    let payload = response.json();
    let token = payload["token"].as_str().expect("expected token");

    app.travel(2.days());
    app.get("/api/files").token(token).await.assert_unauthorized();

    Ok(())
}

#[laravel::test(app = passkey_app)]
async fn a_passkey_challenge_is_session_bound_and_consumed_when_checked(app: Application) -> laravel::Result<()> {
    let challenge = app.post("/login/passkey/options").json(json!({})).await;
    challenge
        .assert_ok()
        .assert_json_path("publicKey.rpId", "vault.example.com");
    assert_eq!(PasskeyChallenge::query().count().await?, 1);
    let invalid = json!({ "credential": { "id": "invalid" } });

    app.post("/login/passkey")
        .json(&invalid)
        .await
        .assert_unprocessable()
        .assert_guest();
    assert_eq!(PasskeyChallenge::query().count().await?, 1);

    app.post("/login/passkey")
        .with_cookies_from(&challenge)
        .json(&invalid)
        .await
        .assert_unprocessable()
        .assert_guest();
    assert_eq!(PasskeyChallenge::query().count().await?, 0);

    app.post("/login/passkey")
        .with_cookies_from(&challenge)
        .json(&invalid)
        .await
        .assert_unprocessable()
        .assert_guest();

    Ok(())
}

#[laravel::test(app = passkey_app)]
async fn account_can_register_a_passkey_and_sign_in_without_a_password(app: Application) -> laravel::Result<()> {
    let start = laravel::time::Timestamp::from_second(1_800_000_000).expect("valid test timestamp");
    app.travel_to(start);
    let user = User::factory().create().await?;
    let session = login(&app, &user).await;
    let password_sign_in = User::find_or_fail(user.id)
        .await?
        .last_signed_in_at
        .expect("password sign-in was recorded");
    let registration = app
        .post("/user/passkeys/options")
        .with_cookies_from(&session)
        .json(json!({}))
        .await;
    registration
        .assert_ok()
        .assert_json_path("publicKey.authenticatorSelection.residentKey", "required");
    let origin = url::Url::parse("https://vault.example.com").expect("valid test origin");
    let authenticator = Authenticator::new(Aaguid::new_empty(), None::<Passkey>, VerifiedUser, RustCryptoBackend);
    let mut device = Client::new(authenticator);
    let credential = device
        .register(&origin, serde_json::from_value(registration.json())?, DefaultClientData)
        .await
        .expect("virtual authenticator must create a resident passkey");

    let registered = app
        .post("/user/passkeys")
        .with_cookies_from(&registration)
        .json(json!({ "name": "Laptop", "credential": credential }))
        .await;
    registered.assert_created().assert_json_path("name", "Laptop");
    let id = registered.json()["id"].as_u64().expect("expected passkey ID");
    assert!(registered.json().get("credential").is_none());
    app.get("/user/passkeys")
        .with_cookies_from(&session)
        .await
        .assert_ok()
        .assert_json_path("0.id", id);

    let setup = app
        .post("/user/two-factor-authentication")
        .with_cookies_from(&session)
        .json(json!({}))
        .await;
    setup.assert_ok();
    let payload = setup.json();
    let totp = Totp::from_url(payload["provisioning_url"].as_str().expect("an authenticator URL"))
        .expect("the setup URI can be imported by an authenticator");
    app.post("/user/confirmed-two-factor-authentication")
        .with_cookies_from(&session)
        .json(json!({ "code": totp.generate(1_800_000_000).to_string() }))
        .await
        .assert_ok();
    app.post("/login")
        .json(json!({ "email": user.email, "password": "password" }))
        .await
        .assert_status(202)
        .assert_guest();

    app.travel(1.minutes());
    let sign_in = app.post("/login/passkey/options").json(json!({})).await;
    sign_in.assert_ok();
    let assertion = device
        .authenticate(&origin, serde_json::from_value(sign_in.json())?, DefaultClientData)
        .await
        .expect("virtual authenticator must sign the challenge");
    let signed_in = app
        .post("/login/passkey")
        .with_cookies_from(&sign_in)
        .json(json!({ "credential": assertion, "remember": true }))
        .await;
    signed_in
        .assert_ok()
        .assert_authenticated_as(&user)
        .assert_cookie_present("remember_web");
    assert!(
        User::find_or_fail(user.id)
            .await?
            .last_signed_in_at
            .is_some_and(|passkey_sign_in| passkey_sign_in > password_sign_in)
    );
    let used = StoredPasskey::query()
        .find(id)
        .await?
        .expect("passkey must still exist");
    assert!(used.last_used_at.is_some());

    let challenge = app.post("/login/passkey/options").json(json!({})).await;
    let assertion = device
        .authenticate(&origin, serde_json::from_value(challenge.json())?, DefaultClientData)
        .await
        .expect("virtual authenticator must sign the challenge");
    let mut user = user;
    update!(user { is_deleting: true }).await?;
    app.post("/login/passkey")
        .with_cookies_from(&challenge)
        .json(json!({"credential":assertion}))
        .await
        .assert_unprocessable()
        .assert_guest();
    assert_eq!(StoredPasskey::find_or_fail(id).await?.revision, used.revision);
    update!(user { is_deleting: false }).await?;

    app.delete(format!("/user/passkeys/{id}"))
        .with_cookies_from(&signed_in)
        .await
        .assert_no_content();
    assert!(StoredPasskey::query().find(id).await?.is_none());

    Ok(())
}

struct VerifiedUser;

#[async_trait::async_trait]
impl UserValidationMethod for VerifiedUser {
    type PasskeyItem = Passkey;

    async fn check_user<'a>(
        &self,
        _hint: UiHint<'a, Self::PasskeyItem>,
        _presence: bool,
        _verification: bool,
    ) -> Result<UserCheck, Ctap2Error> {
        Ok(UserCheck {
            presence: true,
            verification: true,
        })
    }

    fn is_presence_enabled(&self) -> bool {
        true
    }

    fn is_verification_enabled(&self) -> Option<bool> {
        Some(true)
    }
}

fn passkey_app() -> Application {
    app::testing::configure()
        .with_env("APP_URL", "https://vault.example.com")
        .create()
}

async fn login(app: &Application, user: &User) -> TestResponse {
    let response = app
        .post("/login")
        .json(json!({ "email": user.email, "password": "password" }))
        .await;
    response
        .assert_ok()
        .assert_authenticated_as(user)
        .assert_cookie_missing("remember_web");
    response
}
