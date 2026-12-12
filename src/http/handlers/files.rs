use laravel::db;
use laravel::http::{Created, NoContent, UploadedFile};
use laravel::model::{ManyToMany, Model, update};
use laravel::pagination::Paginator;
use laravel::prelude::*;
use laravel::storage;
use laravel::stream::TryStreamExt;
use laravel::validation::Sometimes;
use tokio_util::io::ReaderStream;

use crate::actions::files::{self, FileResource, NewStoredFile};
use crate::models::{Folder, StoredFile, Tag, User};
use crate::support::file_categories::{FileCategory, PreviewKind};

#[laravel::query]
pub struct FileFilters {
    #[validate(max_length(255))]
    q: Option<String>,
    #[validate(max_length(255))]
    mime_type: Option<String>,
    category: Option<FileCategory>,
    folder_id: Option<u64>,
    exclude_folder_id: Option<u64>,
    unfiled: Option<bool>,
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
    folder_id: Option<u64>,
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
    let mut query = StoredFile::query().filter(StoredFile::available_to(owner.id));
    if let Some(name) = filters.q {
        query = query.filter(StoredFile::name.contains(name));
    }
    if let Some(mime_type) = filters.mime_type {
        query = query.filter(StoredFile::mime_type.eq(mime_type));
    }
    if let Some(category) = filters.category {
        query = query.filter(category.condition(StoredFile::mime_type, StoredFile::name));
    }
    if let Some(folder_id) = filters.folder_id {
        query = query.has_where(
            StoredFile::folders,
            Folder::id.eq(folder_id) & Folder::user_id.eq(owner.id),
        );
    } else if filters.unfiled == Some(true) {
        query = query.doesnt_have_where(StoredFile::folders, Folder::user_id.eq(owner.id));
    }
    if let Some(folder_id) = filters.exclude_folder_id {
        query = query.doesnt_have_where(
            StoredFile::folders,
            Folder::id.eq(folder_id) & Folder::user_id.eq(owner.id),
        );
    }
    if let Some(tag_id) = filters.tag_id {
        query = query.has_where(StoredFile::tags, Tag::id.eq(tag_id));
    }

    let page = query
        .with(StoredFile::tags)
        .order_by(StoredFile::id.desc())
        .paginate(filters.per_page)
        .await?;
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
        folder_id: input.folder_id,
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
    let mut file = StoredFile::available_or_fail(&owner, id).await?;
    file.load(StoredFile::tags).await?;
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
        .filter(User::active_owner(StoredFile::user_id))
        .first_or_fail()
        .await?;
    let inline = matches!(
        PreviewKind::for_mime_type(&file.mime_type),
        Some(PreviewKind::Image | PreviewKind::Video | PreviewKind::Audio)
    );
    serve(&file, inline)
}

pub(super) async fn attach_available<P: Model>(
    related: ManyToMany<P, StoredFile>,
    user: &User,
    file_id: u64,
) -> laravel::Result<()> {
    let file = StoredFile::available_or_fail(user, file_id).await?;
    if let Err(error) = related.attach(file.id).await
        && !db::is_unique_violation(&error)
    {
        return Err(error);
    }

    Ok(())
}

pub(super) fn serve(file: &StoredFile, inline: bool) -> laravel::Result<Response> {
    let disk = storage::disk("vault")?;
    let response = if inline {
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
