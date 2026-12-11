use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde::Serialize;

use super::files;
use crate::actions::files::FileResource;
use crate::jobs::file_thumbnail;
use crate::models::{StoredFile, User};
use crate::support::file_categories::{FileCategory, PreviewKind, supports_inline_image};

#[derive(Serialize)]
struct ImageSources {
    thumbnail: Option<String>,
    original: Option<String>,
}

impl ImageSources {
    fn for_file(file: &StoredFile) -> Self {
        Self {
            thumbnail: file_thumbnail::supports_thumbnail(file)
                .then(|| format!("/library/files/{}/thumbnail", file.id)),
            original: supports_inline_image(&file.mime_type).then(|| format!("/library/files/{}/preview", file.id)),
        }
    }
}

#[derive(Serialize)]
struct GalleryImage {
    id: u64,
    name: String,
    size: u64,
    is_public: bool,
    url: Option<String>,
    mime_type: String,
    created_at: Timestamp,
    preview_kind: Option<PreviewKind>,
    sources: ImageSources,
}

impl From<StoredFile> for GalleryImage {
    fn from(file: StoredFile) -> Self {
        Self {
            sources: ImageSources::for_file(&file),
            url: file.shared_url(),
            id: file.id,
            name: file.name,
            size: file.size,
            is_public: file.is_public,
            preview_kind: PreviewKind::for_mime_type(&file.mime_type),
            mime_type: file.mime_type,
            created_at: file.created_at,
        }
    }
}

pub async fn gallery(Authenticated(owner): Authenticated<User>) -> laravel::Result<Page> {
    let images = StoredFile::query()
        .filter(StoredFile::user_id.eq(owner.id) & StoredFile::is_deleting.eq(false))
        .filter(FileCategory::Images.condition(StoredFile::mime_type, StoredFile::name))
        .order_by(StoredFile::id.desc())
        .paginate(24)
        .await?
        .map(GalleryImage::from);

    Ok(inertia::render("Gallery", props! { images }))
}

pub async fn show(Authenticated(owner): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<Page> {
    let mut file = StoredFile::available_or_fail(&owner, id).await?;
    file.load(StoredFile::tags).await?;
    let sources = ImageSources::for_file(&file);
    let file = FileResource::from(file);

    Ok(inertia::render("File", props! { file, sources }))
}

pub async fn preview(Authenticated(owner): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<Response> {
    let file = StoredFile::available_or_fail(&owner, id).await?;
    let Some(kind) = PreviewKind::for_mime_type(&file.mime_type) else {
        return Err(laravel::abort(404));
    };
    let response = files::serve(&file, true)?;
    if kind == PreviewKind::Pdf {
        // Native PDF viewers cannot open responses with the storage layer's sandbox directive.
        return Ok(response
            .with_header("content-security-policy", "default-src 'none'; frame-ancestors 'self'")
            .with_header("x-frame-options", "SAMEORIGIN"));
    }
    Ok(response)
}
