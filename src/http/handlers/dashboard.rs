use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde::Serialize;

use crate::actions::files::FileResource;
use crate::models::{InstanceSettings, ShortLink, Snippet, StoredFile, User};

#[laravel::auth::page(home)]
pub async fn show(Authenticated(user): Authenticated<User>) -> laravel::Result<Page> {
    let stats = LibraryStats::load(Some(user.id)).await?;
    let quota_bytes = match user.quota_bytes {
        Some(quota) => Some(quota),
        None => InstanceSettings::for_page().await?.default_quota_bytes,
    };
    let recent_files: Vec<_> = StoredFile::query()
        .filter(StoredFile::user_id.eq(user.id) & StoredFile::is_deleting.eq(false))
        .order_by(StoredFile::created_at.desc())
        .order_by(StoredFile::id.desc())
        .limit(10)
        .get()
        .await?
        .into_iter()
        .map(FileResource::from)
        .collect();

    Ok(inertia::render(
        "Dashboard",
        props! { stats, quota_bytes, recent_files },
    ))
}

#[derive(Serialize)]
pub(super) struct LibraryStats {
    storage_bytes: i64,
    files: u64,
    pending_deletions: u64,
    snippets: u64,
    short_links: u64,
}

impl LibraryStats {
    pub(super) async fn load(user_id: Option<u64>) -> laravel::Result<Self> {
        let mut files = StoredFile::query();
        let mut snippets = Snippet::query();
        let mut links = ShortLink::query();
        if let Some(user_id) = user_id {
            files = files.filter(StoredFile::user_id.eq(user_id));
            snippets = snippets.filter(Snippet::user_id.eq(user_id));
            links = links.filter(ShortLink::user_id.eq(user_id));
        }

        let storage_bytes: Option<i64> = files.clone().sum(StoredFile::size).await?;
        let pending_deletions = files.clone().filter(StoredFile::is_deleting.eq(true)).count().await?;
        Ok(Self {
            storage_bytes: storage_bytes.unwrap_or_default(),
            files: files.filter(StoredFile::is_deleting.eq(false)).count().await?,
            pending_deletions,
            snippets: snippets.count().await?,
            short_links: links.count().await?,
        })
    }
}
