use laravel::http::NoContent;
use laravel::pagination::Paginator;
use laravel::prelude::*;

use super::files::attach_available;
use crate::actions::files::FileResource;
use crate::models::{StoredFile, Tag, User};

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
) -> laravel::Result<Json<Paginator<FileResource>>> {
    let tag = Tag::owned_or_fail(&user, id).await?;
    let files = tag
        .files()
        .query()
        .filter(StoredFile::available_to(user.id))
        .order_by(StoredFile::id.desc())
        .paginate(50)
        .await?;

    Ok(Json(files.map(FileResource::from)))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params((tag_id, file_id)): Params<(u64, u64)>,
) -> laravel::Result<NoContent> {
    let tag = Tag::owned_or_fail(&user, tag_id).await?;
    attach_available(tag.files(), &user, file_id).await?;

    Ok(NoContent)
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params((tag_id, file_id)): Params<(u64, u64)>,
) -> laravel::Result<NoContent> {
    let tag = Tag::owned_or_fail(&user, tag_id).await?;
    tag.files().detach(file_id).await?;

    Ok(NoContent)
}
