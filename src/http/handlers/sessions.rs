use laravel::auth::Auth;
use laravel::db;
use laravel::hash::Password;
use laravel::http::{IntoResponse, NoContent};
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::time::Timestamp;
use laravel::validation::{ValidRequest, invalid};
use serde_json::json;

use super::{dashboard, password_confirmations, two_factor_challenges};
use crate::actions::two_factor;
use crate::config::passkeys::relying_party;
use crate::models::User;

#[laravel::input]
#[validate(anyone)]
pub struct Credentials {
    #[transform(lowercase)]
    #[validate(required, email, max_length(254))]
    email: String,
    #[validate(required)]
    password: Password,
    #[serde(default)]
    remember: bool,
}

#[laravel::auth::page(login)]
pub async fn create() -> Page {
    inertia::render("Auth/Login", props! { passkeys_enabled => relying_party().is_ok() })
}

pub async fn store(auth: Auth<User>, session: Session, input: ValidRequest<Credentials>) -> laravel::Result<Response> {
    two_factor_challenges::clear(&session);
    let Some(user) = auth.validate(&input.email, &input.password).await? else {
        invalid!(email => "These credentials do not match our records.");
    };
    let inertia = input.request().header("X-Inertia") == Some("true");
    if let Some(credential_id) = two_factor::active_id(user.id).await? {
        two_factor_challenges::begin(&session, user.id, credential_id, input.remember)?;
        let response = if inertia {
            Response::new(Redirect::to(two_factor_challenges::PATH))
        } else {
            Response::new((
                StatusCode::ACCEPTED,
                Json(json!({ "two_factor_required": true, "challenge_url": two_factor_challenges::PATH })),
            ))
        };
        return Ok(response.with_header("cache-control", "no-store"));
    }

    finish(&auth, &session, user, input.remember, inertia).await
}

pub(super) async fn finish(
    auth: &Auth<User>,
    session: &Session,
    user: User,
    remember: bool,
    inertia: bool,
) -> laravel::Result<Response> {
    auth.login(&user).remember(remember).await?;
    record_sign_in(session, &user).await;

    if inertia {
        return Ok(Response::new(Redirect::intended(dashboard::show, ())).with_header("cache-control", "no-store"));
    }

    Ok(Json(user).with_header("cache-control", "no-store"))
}

pub async fn show(Authenticated(user): Authenticated<User>) -> Response {
    Json(user).with_header("cache-control", "no-store")
}

pub async fn destroy(auth: Auth<User>) -> laravel::Result<NoContent> {
    auth.logout().await?;
    Ok(NoContent)
}

pub(super) async fn record_sign_in(session: &Session, user: &User) {
    two_factor_challenges::clear(session);
    password_confirmations::record(session, user);
    let signed_in_at = Timestamp::from(laravel::now());

    // Sign-in activity should not modify the account's profile timestamp.
    if let Err(error) = db::table("users")
        .filter(User::can_access())
        .filter(User::id.eq(user.id) & (User::last_signed_in_at.is_null() | User::last_signed_in_at.lt(signed_in_at)))
        .update(db::values! { last_signed_in_at: signed_in_at })
        .await
    {
        laravel::report(error);
    }
}
