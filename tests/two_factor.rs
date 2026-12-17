use app::models::User;
use laravel::db;
use laravel::testing::{TestResponse, prelude::*};
use laravel::time::Timestamp;
use totp_rs::Totp;

const START: i64 = 1_800_000_000;
const SETTINGS: &str = "/user/two-factor-authentication";
const CONFIRM: &str = "/user/confirmed-two-factor-authentication";
const RECOVERY: &str = "/user/two-factor-recovery-codes";
const CHALLENGE: &str = "/two-factor-challenge";

#[laravel::test]
async fn enrollment_requires_recent_authentication_and_a_code_before_protecting_sign_in(
    app: Application,
) -> laravel::Result<()> {
    at(&app, START);
    let user = User::factory().create().await?;
    let other = User::factory().create().await?;

    app.get(SETTINGS)
        .header("Accept", "application/json")
        .await
        .assert_unauthorized();
    app.post(SETTINGS)
        .acting_as(&user)
        .json(json!({}))
        .await
        .assert_status(423);

    let session = login(&app, &user).await;
    let (secret, totp) = setup(&app, &session).await;
    status(&app, &session, false, 0).await;

    let session = login(&app, &user).await;
    let other_session = login(&app, &other).await;
    let setup_code = generate(&totp, START);
    app.post(CONFIRM)
        .with_cookies_from(&other_session)
        .json(json!({ "code": setup_code }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["code"]);
    app.post(CONFIRM)
        .with_cookies_from(&session)
        .json(json!({ "code": wrong_code(&totp, START) }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["code"]);

    let recovery_codes = confirm(&app, &session, &setup_code).await;
    status(&app, &session, true, 8).await;
    status(&app, &other_session, false, 0).await;

    let stored = db::table("two_factor_credentials")
        .filter(db::col("user_id").eq(user.id))
        .first::<StoredCredential>()
        .await?
        .expect("enrollment stores a credential");
    assert!(!stored.secret.contains(&secret));
    let hashes: Vec<String> = serde_json::from_str(&stored.recovery_hashes)?;
    assert_eq!(hashes.len(), recovery_codes.len());
    assert!(
        hashes
            .iter()
            .all(|hash| hash.len() == 64 && hash.bytes().all(|byte| byte.is_ascii_hexdigit()))
    );
    assert!(recovery_codes.iter().all(|code| !stored.recovery_hashes.contains(code)));

    app.get("/user")
        .with_cookies_from(&session)
        .await
        .assert_ok()
        .assert_json_missing_path("secret")
        .assert_json_missing_path("recovery_hashes");
    Ok(())
}

#[laravel::test]
async fn two_factor_login_redirects_relative_to_the_browser_origin(app: Application) -> laravel::Result<()> {
    at(&app, START);
    let user = User::factory().create().await?;
    let (totp, _) = enroll(&app, &user).await;
    let pending = password_step(&app, &user).await;
    at(&app, START + 60);
    let code = generate(&totp, START + 60);
    app.post(CHALLENGE)
        .with_cookies_from(&pending)
        .header("X-Inertia", "true")
        .form([("code", code.as_str())])
        .await
        .assert_redirect()
        .assert_header("location", "/dashboard")
        .assert_authenticated_as(&user);
    Ok(())
}

#[laravel::test]
async fn two_factor_password_login_preserves_the_intended_page_and_rejects_replayed_codes(
    app: Application,
) -> laravel::Result<()> {
    at(&app, START);
    let user = User::factory().create().await?;
    let (totp, _) = enroll(&app, &user).await;
    let before = User::find_or_fail(user.id).await?.last_signed_in_at;
    let prior = app.get("/settings?tab=security").await;
    prior.assert_redirect().assert_header("location", "/login");
    let pending = app
        .post("/login")
        .with_cookies_from(&prior)
        .header("X-Inertia", "true")
        .form([
            ("email", user.email.as_str()),
            ("password", "password"),
            ("remember", "on"),
        ])
        .await;
    pending
        .assert_redirect_to(laravel::url::to(CHALLENGE))
        .assert_guest()
        .assert_cookie_missing("remember_web");
    assert_eq!(User::find_or_fail(user.id).await?.last_signed_in_at, before);
    app.get("/user")
        .with_cookies_from(&pending)
        .header("Accept", "application/json")
        .await
        .assert_unauthorized();
    app.get(CHALLENGE)
        .with_cookies_from(&pending)
        .await
        .assert_ok()
        .assert_header("cache-control", "no-store")
        .assert_inertia()
        .component("Auth/TwoFactorChallenge");

    let setup_code = generate(&totp, START);
    app.post(CHALLENGE)
        .json(json!({ "code": setup_code }))
        .await
        .assert_unprocessable()
        .assert_guest();
    let wrong = wrong_code(&totp, START);
    app.post(CHALLENGE)
        .with_cookies_from(&pending)
        .header("X-Inertia", "true")
        .form([("code", wrong.as_str())])
        .await
        .assert_invalid(&["code"])
        .assert_session_missing_input("code")
        .assert_cookie_missing("remember_web")
        .assert_guest();
    app.post(CHALLENGE)
        .with_cookies_from(&pending)
        .json(json!({ "code": setup_code }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["code"])
        .assert_guest();

    at(&app, START + 60);
    let current = generate(&totp, START + 60);
    app.post(CHALLENGE)
        .with_cookies_from(&pending)
        .header("X-Inertia", "true")
        .form([("code", current.as_str())])
        .await
        .assert_redirect()
        .assert_header("location", "/settings?tab=security")
        .assert_cookie_present("remember_web")
        .assert_authenticated_as(&user);
    assert!(User::find_or_fail(user.id).await?.last_signed_in_at > before);

    let next = password_step(&app, &user).await;
    app.post(CHALLENGE)
        .with_cookies_from(&next)
        .json(json!({ "code": current }))
        .await
        .assert_unprocessable()
        .assert_guest();
    Ok(())
}

#[laravel::test]
async fn recovery_codes_are_single_use_and_disable_requires_the_current_factor(
    app: Application,
) -> laravel::Result<()> {
    at(&app, START);
    let user = User::factory().create().await?;
    let (totp, recovery_codes) = enroll(&app, &user).await;
    let pending = password_step(&app, &user).await;
    let session = app
        .post(CHALLENGE)
        .with_cookies_from(&pending)
        .json(json!({ "code": recovery_codes[0] }))
        .await;
    session
        .assert_ok()
        .assert_authenticated_as(&user)
        .assert_json_path("id", user.id);
    status(&app, &session, true, 7).await;

    let another = password_step(&app, &user).await;
    app.post(CHALLENGE)
        .with_cookies_from(&another)
        .json(json!({ "code": recovery_codes[0].to_uppercase() }))
        .await
        .assert_unprocessable()
        .assert_guest();

    app.delete(SETTINGS)
        .with_cookies_from(&session)
        .json(json!({ "code": wrong_code(&totp, START) }))
        .await
        .assert_unprocessable();
    status(&app, &session, true, 7).await;
    app.delete(SETTINGS)
        .with_cookies_from(&session)
        .json(json!({ "code": recovery_codes[1] }))
        .await
        .assert_no_content();
    status(&app, &session, false, 0).await;
    login(&app, &user).await;
    Ok(())
}

#[laravel::test]
async fn generating_new_recovery_codes_invalidates_the_old_set(app: Application) -> laravel::Result<()> {
    at(&app, START);
    let user = User::factory().create().await?;
    let session = login(&app, &user).await;
    let (_, totp) = setup(&app, &session).await;
    let old = confirm(&app, &session, &generate(&totp, START)).await;
    at(&app, START + 60);

    app.post(RECOVERY)
        .acting_as(&user)
        .json(json!({ "code": generate(&totp, START + 60) }))
        .await
        .assert_status(423);
    let response = app
        .post(RECOVERY)
        .with_cookies_from(&session)
        .json(json!({ "code": generate(&totp, START + 60) }))
        .await;
    let new = codes(&response);
    assert!(old.iter().all(|code| !new.contains(code)));

    let pending = password_step(&app, &user).await;
    let rejected = app
        .post(CHALLENGE)
        .with_cookies_from(&pending)
        .json(json!({ "code": old[0] }))
        .await;
    rejected.assert_unprocessable().assert_guest();
    app.post(CHALLENGE)
        .with_cookies_from(&rejected)
        .json(json!({ "code": new[0] }))
        .await
        .assert_ok()
        .assert_authenticated_as(&user);
    Ok(())
}

#[laravel::test]
async fn a_valid_code_cannot_complete_an_expired_password_challenge(app: Application) -> laravel::Result<()> {
    at(&app, START);
    let user = User::factory().create().await?;
    let (totp, _) = enroll(&app, &user).await;
    let pending = password_step(&app, &user).await;

    at(&app, START + 16 * 60);
    app.post(CHALLENGE)
        .with_cookies_from(&pending)
        .json(json!({ "code": generate(&totp, START + 16 * 60) }))
        .await
        .assert_unprocessable()
        .assert_guest();
    app.get(CHALLENGE)
        .with_cookies_from(&pending)
        .await
        .assert_redirect_to(laravel::url::to("/login"))
        .assert_guest();
    Ok(())
}

#[laravel::test]
async fn verification_attempts_are_limited_across_password_challenges_for_the_same_account(
    app: Application,
) -> laravel::Result<()> {
    at(&app, START);
    let user = User::factory().create().await?;
    let (totp, _) = enroll(&app, &user).await;
    let now = START + 120;
    at(&app, now);
    let first = password_step(&app, &user).await;
    let second = password_step(&app, &user).await;
    let wrong = wrong_code(&totp, now);
    for session in [&first, &second, &first, &second, &first] {
        app.post(CHALLENGE)
            .with_cookies_from(session)
            .json(json!({ "code": wrong }))
            .await
            .assert_unprocessable()
            .assert_guest();
    }

    app.post(CHALLENGE)
        .with_cookies_from(&second)
        .json(json!({ "code": generate(&totp, now) }))
        .await
        .assert_status(429)
        .assert_guest();
    Ok(())
}

#[derive(db::FromRow)]
struct StoredCredential {
    secret: String,
    recovery_hashes: String,
}

fn at(app: &Application, seconds: i64) {
    app.travel_to(Timestamp::from_second(seconds).expect("valid test timestamp"));
}

fn generate(totp: &Totp, seconds: i64) -> String {
    totp.generate(u64::try_from(seconds).expect("test timestamp is after the epoch"))
        .to_string()
}

fn wrong_code(totp: &Totp, seconds: i64) -> String {
    let expected = [-30, 0, 30].map(|offset| generate(totp, seconds + offset));
    (0..5)
        .map(|code| format!("{code:06}"))
        .find(|code| !expected.contains(code))
        .expect("a wrong code always exists")
}

async fn login(app: &Application, user: &User) -> TestResponse {
    let response = app
        .post("/login")
        .json(json!({ "email": user.email, "password": "password" }))
        .await;
    response.assert_ok().assert_authenticated_as(user);
    response
}

async fn password_step(app: &Application, user: &User) -> TestResponse {
    let response = app
        .post("/login")
        .json(json!({ "email": user.email, "password": "password" }))
        .await;
    response
        .assert_status(202)
        .assert_header("cache-control", "no-store")
        .assert_json_path("two_factor_required", true)
        .assert_json_path("challenge_url", CHALLENGE)
        .assert_json_missing_path("id")
        .assert_guest();
    response
}

async fn setup(app: &Application, session: &TestResponse) -> (String, Totp) {
    let response = app.post(SETTINGS).with_cookies_from(session).json(json!({})).await;
    response.assert_ok().assert_header("cache-control", "no-store");
    let payload = response.json();
    let secret = payload["secret"]
        .as_str()
        .expect("a new setup exposes its secret")
        .to_owned();
    let uri = payload["provisioning_url"]
        .as_str()
        .expect("expected an authenticator URI");
    let totp = Totp::from_url(uri).expect("the setup URI can be imported by an authenticator");
    let uri = url::Url::parse(uri).expect("valid setup URI");
    assert_eq!(
        uri.query_pairs()
            .find(|(key, _)| key == "secret")
            .map(|(_, secret)| secret)
            .as_deref(),
        Some(secret.as_str())
    );
    assert_eq!(totp.digits(), 6);
    assert_eq!(totp.step(), 30);
    (secret, totp)
}

async fn confirm(app: &Application, session: &TestResponse, code: &str) -> Vec<String> {
    let response = app
        .post(CONFIRM)
        .with_cookies_from(session)
        .json(json!({ "code": code }))
        .await;
    codes(&response)
}

async fn enroll(app: &Application, user: &User) -> (Totp, Vec<String>) {
    let session = login(app, user).await;
    let (_, totp) = setup(app, &session).await;
    let recovery = confirm(app, &session, &generate(&totp, START)).await;
    (totp, recovery)
}

fn codes(response: &TestResponse) -> Vec<String> {
    response
        .assert_ok()
        .assert_header("cache-control", "no-store")
        .assert_json_count_at("recovery_codes", 8);
    serde_json::from_value(response.json()["recovery_codes"].clone()).expect("expected recovery codes")
}

async fn status(app: &Application, session: &TestResponse, enabled: bool, remaining: u32) {
    app.get(SETTINGS)
        .with_cookies_from(session)
        .await
        .assert_ok()
        .assert_json_path("enabled", enabled)
        .assert_json_path("recovery_codes_remaining", remaining)
        .assert_json_missing_path("secret")
        .assert_json_missing_path("provisioning_url")
        .assert_json_missing_path("recovery_codes");
}

#[laravel::test]
async fn a_pending_password_challenge_is_cancelled_when_account_deletion_begins(
    app: Application,
) -> laravel::Result<()> {
    at(&app, START);
    let mut user = User::factory().create().await?;
    let (_, codes) = enroll(&app, &user).await;
    let pending = password_step(&app, &user).await;
    laravel::model::update!(user { is_deleting: true }).await?;
    app.post(CHALLENGE)
        .with_cookies_from(&pending)
        .json(json!({ "code": codes[0] }))
        .await
        .assert_unprocessable()
        .assert_guest();
    app.get(CHALLENGE)
        .with_cookies_from(&pending)
        .await
        .assert_redirect_to(laravel::url::to("/login"));
    Ok(())
}

#[laravel::test]
async fn expired_enrollment_requires_a_new_secret_even_with_a_current_code(app: Application) -> laravel::Result<()> {
    at(&app, START);
    let user = User::factory().create().await?;
    let session = login(&app, &user).await;
    let (secret, totp) = setup(&app, &session).await;
    let expired = START + 11 * 60;
    at(&app, expired);
    app.post(CONFIRM)
        .with_cookies_from(&session)
        .json(json!({ "code": generate(&totp, expired) }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["code"]);
    status(&app, &session, false, 0).await;
    let (replacement, _) = setup(&app, &session).await;
    assert_ne!(replacement, secret);
    Ok(())
}
