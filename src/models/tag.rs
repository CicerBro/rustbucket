use laravel::auth::{Access, policy};
use laravel::model::{BelongsToMany, model};
use laravel::prelude::*;
use laravel::time::Timestamp;

use crate::models::{StoredFile, User};

#[model]
pub struct Tag {
    pub id: u64,
    pub user_id: u64,
    pub name: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to_many(table = "file_tag", related_join_key = "file_id")]
    pub files: BelongsToMany<StoredFile>,
}

impl Tag {
    pub async fn owned_or_fail(user: &User, id: u64) -> laravel::Result<Self> {
        let tag = Self::find_or_fail(id).await?;
        user.authorize(TagPolicy::manage, &tag).await?;
        Ok(tag)
    }
}

pub struct TagPolicy;

#[policy]
impl TagPolicy {
    pub fn manage(user: &User, tag: &Tag) -> Access {
        if tag.user_id == user.id {
            Access::allow()
        } else {
            Access::deny_as_not_found()
        }
    }
}
