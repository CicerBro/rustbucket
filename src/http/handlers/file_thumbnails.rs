use laravel::http::IntoResponse;
use laravel::prelude::*;
use laravel::storage;

use crate::jobs::file_thumbnail;
use crate::models::{StoredFile, User};

pub async fn show(Authenticated(owner): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<Response> {
    let file = StoredFile::available_or_fail(&owner, id).await?;
    let preview = storage::disk("vault")?
        .response(&file_thumbnail::storage_path(&file))?
        .name("thumbnail.webp")
        .content_type("image/webp")
        .into_response()
        .with_headers([
            ("cache-control", "private, no-store"),
            ("x-content-type-options", "nosniff"),
        ]);

    Ok(preview)
}
