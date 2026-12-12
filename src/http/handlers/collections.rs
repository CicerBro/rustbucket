use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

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
    inertia::render("Library", props! { collection })
}
