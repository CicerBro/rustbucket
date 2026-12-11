use laravel::auth::Auth;
use laravel::db;
use laravel::hash::Password;
use laravel::http::{IntoResponse, NoContent};
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::time::Timestamp;
use laravel::validation::ValidRequest;

use super::{dashboard, password_confirmations};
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
}

#[laravel::auth::page(login)]
pub async fn create() -> Page {
    inertia::render("Auth/Login", props! { passkeys_enabled => relying_party().is_ok() })
}

pub async fn store(auth: Auth<User>, session: Session, input: ValidRequest<Credentials>) -> laravel::Result<Response> {
    let user = auth.attempt(&input.email, &input.password).await?;
    record_sign_in(&session, &user).await;

    if input.request().header("X-Inertia") == Some("true") {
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
    password_confirmations::record(session, user);
    let signed_in_at = Timestamp::from(laravel::now());

    // Sign-in activity should not modify the account's profile timestamp.
    if let Err(error) = db::table("users")
        .filter(User::id.eq(user.id) & (User::last_signed_in_at.is_null() | User::last_signed_in_at.lt(signed_in_at)))
        .update(db::values! { last_signed_in_at: signed_in_at })
        .await
    {
        laravel::report(error);
    }
}
