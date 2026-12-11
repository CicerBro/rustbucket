use laravel::auth::{Access, policy};
use laravel::model::model;
use laravel::time::Timestamp;

use crate::models::User;

#[model]
pub struct ShortLink {
    pub id: u64,
    #[serde(skip)]
    pub user_id: u64,
    pub identifier: String,
    pub destination: String,
    pub expires_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

pub struct ShortLinkPolicy;

#[policy]
impl ShortLinkPolicy {
    pub fn manage(user: &User, link: &ShortLink) -> Access {
        if user.id == link.user_id {
            Access::allow()
        } else {
            Access::deny_as_not_found()
        }
    }
}
