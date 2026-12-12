use laravel::db;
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

#[laravel::query]
pub struct ApiKeyListOptions {
    paginated: Option<bool>,
}

#[derive(Serialize)]
struct IssuedKey {
    api_key: ApiKey,
    token: String,
}

#[derive(db::FromRow, Serialize)]
struct ApiKeyMetadata {
    id: u64,
    user_id: u64,
    name: String,
    expires_at: Timestamp,
    created_at: Timestamp,
    updated_at: Timestamp,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Query(options): Query<ApiKeyListOptions>,
) -> laravel::Result<Response> {
    let keys = db::table("api_keys")
        .select((
            ApiKey::id,
            ApiKey::user_id,
            ApiKey::name,
            ApiKey::expires_at,
            ApiKey::created_at,
            ApiKey::updated_at,
        ))
        .filter(ApiKey::user_id.eq(user.id))
        .order_by(ApiKey::id.desc());

    let response = if options.paginated == Some(true) {
        let page = keys.cursor_paginate::<ApiKeyMetadata>(25).await?.with_query_string();
        Json(page).into_response()
    } else {
        Json(keys.get::<ApiKeyMetadata>().await?).into_response()
    };

    Ok(response.with_header("cache-control", "no-store"))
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
