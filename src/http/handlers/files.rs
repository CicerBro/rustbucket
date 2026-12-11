use laravel::http::{Created, NoContent, UploadedFile};
use laravel::model::update;
use laravel::pagination::Paginator;
use laravel::prelude::*;
use laravel::storage;
use laravel::stream::TryStreamExt;
use laravel::validation::Sometimes;
use tokio_util::io::ReaderStream;

use crate::actions::files::{self, FileResource, NewStoredFile};
use crate::models::{Folder, StoredFile, Tag, User};

#[laravel::query]
pub struct FileFilters {
    #[validate(max_length(255))]
    q: Option<String>,
    #[validate(max_length(255))]
    mime_type: Option<String>,
    folder_id: Option<u64>,
    tag_id: Option<u64>,
    #[default = 30]
    #[validate(min_value(1), max_value(100))]
    per_page: u64,
}

#[laravel::input]
#[validate(authenticated)]
pub struct UploadFile {
    #[validate(required, file)]
    file: UploadedFile,
    is_public: Option<bool>,
}

#[laravel::input(fills = StoredFile)]
#[validate(authenticated)]
pub struct UpdateFile {
    #[validate(required, max_length(255))]
    name: Sometimes<String>,
    is_public: Sometimes<bool>,
}

pub async fn index(
    Authenticated(owner): Authenticated<User>,
    Query(filters): Query<FileFilters>,
) -> laravel::Result<Json<Paginator<FileResource>>> {
    let mut query = StoredFile::query().filter(StoredFile::user_id.eq(owner.id) & StoredFile::is_deleting.eq(false));
    if let Some(name) = filters.q {
        query = query.filter(StoredFile::name.contains(name));
    }
    if let Some(mime_type) = filters.mime_type {
        query = query.filter(StoredFile::mime_type.eq(mime_type));
    }
    if let Some(folder_id) = filters.folder_id {
        query = query.has_where(StoredFile::folders, Folder::id.eq(folder_id));
    }
    if let Some(tag_id) = filters.tag_id {
        query = query.has_where(StoredFile::tags, Tag::id.eq(tag_id));
    }

    let page = query.order_by(StoredFile::id.desc()).paginate(filters.per_page).await?;
    Ok(Json(page.with_query_string().map(FileResource::from)))
}

pub async fn store(
    Authenticated(owner): Authenticated<User>,
    Valid(input): Valid<UploadFile>,
) -> laravel::Result<Created<FileResource>> {
    let upload = NewStoredFile {
        name: input.file.client_name(),
        mime_type: input.file.content_type(),
        size: input.file.size(),
        is_public: input.is_public.unwrap_or(true),
        identifier: files::new_identifier(),
    };
    let contents = tokio::fs::File::open(input.file.path()).await?;
    let file = files::store(&owner, upload, ReaderStream::new(contents).err_into()).await?;
    Ok(Created(file.into()))
}

pub async fn show(
    Authenticated(owner): Authenticated<User>,
    Params(id): Params<u64>,
) -> laravel::Result<Json<FileResource>> {
    let file = StoredFile::available_or_fail(&owner, id).await?;
    Ok(Json(file.into()))
}

pub async fn update(
    Authenticated(owner): Authenticated<User>,
    Params(id): Params<u64>,
    Valid(input): Valid<UpdateFile>,
) -> laravel::Result<Json<FileResource>> {
    let mut file = StoredFile::available_or_fail(&owner, id).await?;
    if let Sometimes::Present(name) = &input.name {
        files::validate_upload_name(name)?;
    }
    update!(file { ..input }).await?;
    Ok(Json(file.into()))
}

pub async fn destroy(Authenticated(owner): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<NoContent> {
    let file = StoredFile::owned_or_fail(&owner, id).await?;
    files::destroy(file).await?;
    Ok(NoContent)
}

pub async fn download(Authenticated(owner): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<Response> {
    let file = StoredFile::available_or_fail(&owner, id).await?;
    serve(&file, false)
}

pub async fn shared(Params(identifier): Params<String>) -> laravel::Result<Response> {
    let file = StoredFile::query()
        .filter(
            StoredFile::identifier.eq(identifier) & StoredFile::is_public.eq(true) & StoredFile::is_deleting.eq(false),
        )
        .first_or_fail()
        .await?;
    serve(&file, true)
}

fn serve(file: &StoredFile, inline: bool) -> laravel::Result<Response> {
    let disk = storage::disk("vault")?;
    let safe_inline = matches!(
        file.mime_type.as_str(),
        "image/avif" | "image/bmp" | "image/gif" | "image/jpeg" | "image/png" | "image/webp"
    ) || file.mime_type.starts_with("audio/")
        || file.mime_type.starts_with("video/");
    let response = if inline && safe_inline {
        disk.response(&file.storage_path())?
    } else {
        disk.download(&file.storage_path())?
    };
    Ok(response
        .name(&file.name)
        .content_type(&file.mime_type)
        .into_response()
        .with_header("cache-control", "private, no-store"))
}
