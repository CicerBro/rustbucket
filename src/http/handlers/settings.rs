use laravel::inertia::{self, Page, props};

use crate::config::passkeys::relying_party;

pub async fn show() -> Page {
    inertia::render("Settings", props! { passkeys_enabled => relying_party().is_ok() })
}
