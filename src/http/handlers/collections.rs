use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::config::vault::Vault;

pub async fn files() -> Page {
    page("files")
}

pub async fn snippets() -> Page {
    page("snippets")
}

pub async fn short_links() -> Page {
    page("short-links")
}

#[laravel::query]
pub struct LegacyLibrary {
    tab: Option<String>,
}

pub async fn show(Query(query): Query<LegacyLibrary>) -> Redirect {
    let path = match query.tab.as_deref() {
        Some("snippets") => "/dashboard/snippets",
        Some("short-links") => "/dashboard/short-links",
        _ => "/dashboard/files",
    };

    Redirect::to(path)
}

fn page(collection: &'static str) -> Page {
    inertia::render(
        "Library",
        props! {
            collection,
            max_file_bytes => laravel::config().section::<Vault>().max_file_bytes,
        },
    )
}
