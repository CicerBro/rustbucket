use laravel::auth::{RequestGuard, UserProvider};
use laravel::container::singleton;
use laravel::db::{self, values};
use laravel::hash::PasswordHash;
use laravel::prelude::*;
use laravel::time::Timestamp;

use crate::models::{ApiKey, User};

#[singleton]
pub struct ActiveUsers;

impl UserProvider for ActiveUsers {
    type User = User;

    async fn find(&self, id: &u64) -> laravel::Result<Option<User>> {
        User::find_active(*id).await
    }

    async fn find_for_login(&self, login: &str) -> laravel::Result<Option<User>> {
        User::query()
            .filter(User::email.eq(login) & User::can_access())
            .first()
            .await
    }

    async fn update_password(&self, user: &User, password: &PasswordHash) -> laravel::Result<()> {
        db::table("users")
            .filter(User::id.eq(user.id) & User::can_access())
            .update(values! { password: password.clone(), updated_at: laravel::now().timestamp() })
            .await?;
        Ok(())
    }

    async fn update_remember_token(&self, user: &User, token: &str) -> laravel::Result<()> {
        db::table("users")
            .filter(User::id.eq(user.id) & User::can_access())
            .update(values! { remember_token: token })
            .await?;
        Ok(())
    }
}

#[singleton]
pub struct ApiTokens;

impl RequestGuard for ApiTokens {
    type User = User;

    async fn user(&self, request: &mut Request) -> laravel::Result<Option<User>> {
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

        User::find_active(key.user_id).await
    }
}
