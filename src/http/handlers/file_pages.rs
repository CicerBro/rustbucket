use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde::Serialize;

use super::files;
use crate::actions::files::FileResource;
use crate::config::vault::Vault;
use crate::jobs::file_thumbnail;
use crate::models::{Folder, InstanceSettings, StoredFile, User};
use crate::support::file_categories::{FileCategory, PreviewKind, supports_inline_image};

#[laravel::query]
pub struct FileLocation {
    folder_id: Option<u64>,
    upload_folder_id: Option<u64>,
}

pub async fn index(
    Authenticated(owner): Authenticated<User>,
    Query(location): Query<FileLocation>,
) -> laravel::Result<Page> {
    let folder = match location.folder_id.or(location.upload_folder_id) {
        Some(id) => Some(Folder::owned_or_fail(&owner, id).await?),
        None => None,
    };
    let zip_enabled = InstanceSettings::for_page().await?.folder_zip_enabled;
    let max_file_bytes = laravel::config().section::<Vault>().max_file_bytes;

    Ok(inertia::render("Files", props! { folder, zip_enabled, max_file_bytes }))
}

#[derive(Serialize)]
struct ImageSources {
    thumbnail: Option<String>,
    original: Option<String>,
}

impl ImageSources {
    fn for_file(file: &StoredFile) -> Self {
        Self {
            thumbnail: (file_thumbnail::supports_thumbnail(file) || file_thumbnail::accepts_browser_thumbnail(file))
                .then(|| format!("/library/files/{}/thumbnail", file.id)),
            original: supports_inline_image(&file.mime_type).then(|| format!("/library/files/{}/preview", file.id)),
        }
    }
}

#[derive(Serialize)]
struct GalleryItem {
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

impl From<StoredFile> for GalleryItem {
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
    let media = StoredFile::query()
        .filter(StoredFile::user_id.eq(owner.id) & StoredFile::is_deleting.eq(false))
        .filter(
            FileCategory::Images.condition(StoredFile::mime_type, StoredFile::name)
                | FileCategory::Video.condition(StoredFile::mime_type, StoredFile::name),
        )
        .order_by(StoredFile::id.desc())
        .paginate(24)
        .await?
        .map(GalleryItem::from);
    let max_file_bytes = laravel::config().section::<Vault>().max_file_bytes;

    Ok(inertia::render("Gallery", props! { media, max_file_bytes }))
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
