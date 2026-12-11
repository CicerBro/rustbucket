use laravel::http::{Created, IntoResponse, NoContent};
use laravel::model::create;
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde::Serialize;

use super::password_confirmations;
use crate::models::{ApiKey, User};

#[laravel::input]
#[validate(authenticated)]
pub struct NewApiKey {
    #[validate(required, max_length(100))]
    name: String,
    #[validate(min_value(1), max_value(365))]
    expires_in_days: Option<i64>,
}

#[derive(Serialize)]
struct IssuedKey {
    api_key: ApiKey,
    token: String,
}

pub async fn index(Authenticated(user): Authenticated<User>) -> laravel::Result<Response> {
    let keys = ApiKey::query()
        .filter(ApiKey::user_id.eq(user.id))
        .order_by(ApiKey::id.desc())
        .get()
        .await?;

    Ok(Json(keys).with_header("cache-control", "no-store"))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    session: Session,
    Valid(input): Valid<NewApiKey>,
) -> laravel::Result<Response> {
    password_confirmations::require(&session, &user)?;

    let secret = laravel::str::random(ApiKey::SECRET_LENGTH);
    let token = format!("{}{secret}", ApiKey::TOKEN_PREFIX);
    let expires_at = Timestamp::from(laravel::now() + input.expires_in_days.unwrap_or(90).days());
    let api_key = create!(ApiKey {
        user_id: user.id,
        name: input.name,
        token_hash: ApiKey::hash_token(&token),
        expires_at,
    })
    .await?;

    Ok(Created(IssuedKey { api_key, token }).with_header("cache-control", "no-store"))
}

pub async fn destroy(Authenticated(user): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<NoContent> {
    let deleted = ApiKey::query()
        .filter(ApiKey::id.eq(id) & ApiKey::user_id.eq(user.id))
        .delete()
        .await?;
    if deleted == 0 {
        return Err(laravel::abort(404));
    }

    Ok(NoContent)
}
