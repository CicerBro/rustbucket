use laravel::auth::RequestGuard;
use laravel::container::singleton;
use laravel::prelude::*;
use laravel::time::Timestamp;

use crate::models::{ApiKey, User};

#[singleton]
pub struct ApiTokens;

impl RequestGuard for ApiTokens {
    type User = User;

    async fn user(&self, request: &Request) -> laravel::Result<Option<User>> {
        let Some(token) = request.bearer_token() else {
            return Ok(None);
        };
        let Some(secret) = token.strip_prefix(ApiKey::TOKEN_PREFIX) else {
            return Ok(None);
        };
        if secret.len() != ApiKey::SECRET_LENGTH || !secret.bytes().all(|byte| byte.is_ascii_alphanumeric()) {
            return Ok(None);
        }

        let Some(key) = ApiKey::query()
            .filter(ApiKey::token_hash.eq(ApiKey::hash_token(token)))
            .filter(ApiKey::expires_at.gt(Timestamp::from(laravel::now())))
            .first()
            .await?
        else {
            return Ok(None);
        };

        User::query().find(key.user_id).await
    }
}
