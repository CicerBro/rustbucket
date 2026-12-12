use laravel::auth::{Access, policy};
use laravel::model::{BelongsToMany, model};
use laravel::prelude::*;
use laravel::time::Timestamp;

use super::{Folder, Tag, User};
use crate::support::public_url;

#[model]
pub struct StoredFile {
    pub id: u64,
    pub user_id: u64,
    pub identifier: String,
    #[serde(skip)]
    pub storage_key: String,
    pub name: String,
    pub mime_type: String,
    pub size: u64,
    pub is_public: bool,
    #[default]
    #[serde(skip)]
    pub is_deleting: bool,
    #[serde(skip)]
    pub deletion_started_at: Option<Timestamp>,
    #[serde(skip)]
    pub deletion_retry_at: Option<Timestamp>,
    #[default]
    #[serde(skip)]
    pub deletion_attempts: u32,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to_many(table = "folder_file", foreign_join_key = "file_id", related_join_key = "folder_id")]
    pub folders: BelongsToMany<Folder>,
    #[belongs_to_many(table = "file_tag", foreign_join_key = "file_id", related_join_key = "tag_id")]
    pub tags: BelongsToMany<Tag>,
}

impl StoredFile {
    pub(crate) fn available_to(user_id: u64) -> laravel::db::Condition {
        Self::user_id.eq(user_id) & Self::is_deleting.eq(false)
    }

    pub async fn owned_or_fail(user: &User, id: u64) -> laravel::Result<Self> {
        let file = Self::query().filter(Self::id.eq(id)).first_or_fail().await?;
        user.authorize(StoredFilePolicy::manage, &file).await?;
        Ok(file)
    }

    pub async fn available_or_fail(user: &User, id: u64) -> laravel::Result<Self> {
        let file = Self::owned_or_fail(user, id).await?;
        if file.is_deleting {
            return Err(laravel::abort(404));
        }
        Ok(file)
    }

    pub fn shared_url(&self) -> Option<String> {
        (self.is_public && !self.is_deleting).then(|| self.public_url())
    }

    pub(crate) fn public_url(&self) -> String {
        public_url::to(&format!("/f/{}", self.identifier))
    }

    pub(crate) fn storage_path(&self) -> String {
        format!("files/{}", self.storage_key)
    }
}

pub struct StoredFilePolicy;

#[policy]
impl StoredFilePolicy {
    pub fn manage(user: &User, file: &StoredFile) -> Access {
        if file.user_id == user.id {
            Access::allow()
        } else {
            Access::deny_as_not_found()
        }
    }
}
