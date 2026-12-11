use laravel::auth::{Access, policy};
use laravel::model::{BelongsToMany, model};
use laravel::prelude::*;
use laravel::time::Timestamp;

use crate::models::{StoredFile, User};

#[model]
pub struct Folder {
    pub id: u64,
    pub user_id: u64,
    pub name: String,
    pub share_token: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to_many(table = "folder_file", related_join_key = "file_id")]
    pub files: BelongsToMany<StoredFile>,
}

impl Folder {
    pub async fn owned_or_fail(user: &User, id: u64) -> laravel::Result<Self> {
        let folder = Self::find_or_fail(id).await?;
        user.authorize(FolderPolicy::manage, &folder).await?;
        Ok(folder)
    }
}

pub struct FolderPolicy;

#[policy]
impl FolderPolicy {
    pub fn manage(user: &User, folder: &Folder) -> Access {
        if folder.user_id == user.id {
            Access::allow()
        } else {
            Access::deny_as_not_found()
        }
    }
}
