use laravel::inertia::{self, Page, props};
use url::Url;

use crate::config::{site::Site, vault::Vault};

pub async fn show() -> Page {
    let config = laravel::config();
    let site = config.section::<Site>();
    let repository_url = site
        .repository_url
        .as_deref()
        .and_then(|value| Url::parse(value).ok())
        .filter(|url| {
            matches!(url.scheme(), "http" | "https")
                && url.host().is_some()
                && url.username().is_empty()
                && url.password().is_none()
        })
        .map(|url| url.to_string());

    inertia::render(
        "Welcome",
        props! {
            repository_url => repository_url,
            max_file_bytes => config.section::<Vault>().max_file_bytes,
        },
    )
}
