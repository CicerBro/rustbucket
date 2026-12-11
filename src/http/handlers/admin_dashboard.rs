use laravel::db::{self, FromRow};
use laravel::inertia::{self, Page, props};
use laravel::time::Timestamp;
use serde::Serialize;

use super::dashboard::LibraryStats;
use crate::models::User;

pub async fn show() -> laravel::Result<Page> {
    let stats = AdminStats {
        library: LibraryStats::load(None).await?,
        users: User::query().count().await?,
    };
    let recent_sign_ins = db::table("users")
        .select(["id", "name", "email", "last_signed_in_at"])
        .filter(User::last_signed_in_at.is_not_null())
        .order_by(User::last_signed_in_at.desc())
        .order_by(User::id.desc())
        .limit(10)
        .get::<RecentSignIn>()
        .await?;

    Ok(inertia::render("Admin/Overview", props! { stats, recent_sign_ins }))
}

#[derive(Serialize)]
struct AdminStats {
    #[serde(flatten)]
    library: LibraryStats,
    users: u64,
}

#[derive(FromRow, Serialize)]
struct RecentSignIn {
    id: u64,
    name: String,
    email: String,
    last_signed_in_at: Timestamp,
}
