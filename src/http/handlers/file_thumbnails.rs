use laravel::http::{IntoResponse, NoContent, UploadedFile};
use laravel::prelude::*;
use laravel::storage;

use crate::jobs::file_thumbnail;
use crate::models::{InstanceSettings, StoredFile, User};

#[laravel::input]
#[validate(authenticated)]
pub struct UploadThumbnail {
    #[validate(required, mimes("webp", "jpeg", "png"), max_kilobytes(1024))]
    file: UploadedFile,
}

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

pub async fn store(
    Authenticated(owner): Authenticated<User>,
    Params(id): Params<u64>,
    Valid(input): Valid<UploadThumbnail>,
) -> laravel::Result<NoContent> {
    let file = StoredFile::available_or_fail(&owner, id).await?;
    if !file_thumbnail::accepts_browser_thumbnail(&file) || !InstanceSettings::thumbnails_enabled().await? {
        return Err(laravel::abort(404));
    }

    let source = tokio::fs::read(input.file.path()).await?;
    file_thumbnail::store_browser_thumbnail(&file, source).await?;
    Ok(NoContent)
}
