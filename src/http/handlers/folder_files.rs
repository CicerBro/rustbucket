use laravel::db;
use laravel::http::NoContent;
use laravel::pagination::Paginator;
use laravel::prelude::*;

use crate::actions::files::FileResource;
use crate::models::{Folder, StoredFile, User};

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
) -> laravel::Result<Json<Paginator<FileResource>>> {
    let folder = Folder::owned_or_fail(&user, id).await?;
    let files = folder
        .files()
        .query()
        .filter(StoredFile::user_id.eq(user.id) & StoredFile::is_deleting.eq(false))
        .order_by(StoredFile::id.desc())
        .paginate(50)
        .await?;

    Ok(Json(files.map(FileResource::from)))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params((folder_id, file_id)): Params<(u64, u64)>,
) -> laravel::Result<NoContent> {
    let folder = Folder::owned_or_fail(&user, folder_id).await?;
    let file = StoredFile::available_or_fail(&user, file_id).await?;

    if let Err(error) = folder.files().attach(file.id).await
        && !db::is_unique_violation(&error)
    {
        return Err(error);
    }

    Ok(NoContent)
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params((folder_id, file_id)): Params<(u64, u64)>,
) -> laravel::Result<NoContent> {
    let folder = Folder::owned_or_fail(&user, folder_id).await?;
    folder.files().detach(file_id).await?;

    Ok(NoContent)
}
