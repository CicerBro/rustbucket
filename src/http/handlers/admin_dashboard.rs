use laravel::inertia::{self, Page, props};
use serde::Serialize;

use super::dashboard::LibraryStats;
use crate::models::User;

pub async fn show() -> laravel::Result<Page> {
    let stats = AdminStats {
        library: LibraryStats::load(None).await?,
        users: User::query().count().await?,
    };

    Ok(inertia::render("Admin/Overview", props! { stats }))
}

#[derive(Serialize)]
struct AdminStats {
    #[serde(flatten)]
    library: LibraryStats,
    users: u64,
}
