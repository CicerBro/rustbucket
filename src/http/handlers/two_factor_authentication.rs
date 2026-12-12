use laravel::http::{IntoResponse, NoContent};
use laravel::prelude::*;
use serde::Serialize;

use super::password_confirmations;
use crate::actions::two_factor;
use crate::models::{TwoFactorCredential, User};

#[laravel::input]
#[validate(authenticated)]
pub struct Code {
    #[validate(required, max_length(128))]
    code: String,
}

#[derive(Serialize)]
struct Status {
    enabled: bool,
    recovery_codes_remaining: usize,
}

#[derive(Serialize)]
struct RecoveryCodes {
    recovery_codes: Vec<String>,
}

pub async fn show(Authenticated(user): Authenticated<User>) -> laravel::Result<Response> {
    let active = TwoFactorCredential::query()
        .filter(TwoFactorCredential::user_id.eq(user.id) & TwoFactorCredential::confirmed_at.is_not_null())
        .first()
        .await?;

    Ok(Json(Status {
        enabled: active.is_some(),
        recovery_codes_remaining: active.map_or(0, |credential| credential.recovery_hashes.0.len()),
    })
    .with_header("cache-control", "no-store"))
}

pub async fn store(Authenticated(user): Authenticated<User>, session: Session) -> laravel::Result<Response> {
    password_confirmations::require(&session, &user)?;
    Ok(Json(two_factor::begin(&user).await?).with_header("cache-control", "no-store"))
}

pub async fn confirm(
    Authenticated(user): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Code>,
) -> laravel::Result<Response> {
    password_confirmations::require(&session, &user)?;
    let recovery_codes = two_factor::confirm(user.id, &input.code).await?;
    Ok(Json(RecoveryCodes { recovery_codes }).with_header("cache-control", "no-store"))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Code>,
) -> laravel::Result<NoContent> {
    password_confirmations::require(&session, &user)?;
    two_factor::disable(user.id, &input.code).await?;
    Ok(NoContent)
}

pub async fn regenerate_recovery_codes(
    Authenticated(user): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Code>,
) -> laravel::Result<Response> {
    password_confirmations::require(&session, &user)?;
    let recovery_codes = two_factor::regenerate_recovery_codes(user.id, &input.code).await?;
    Ok(Json(RecoveryCodes { recovery_codes }).with_header("cache-control", "no-store"))
}
