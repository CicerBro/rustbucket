use std::collections::HashSet;

use laravel::db::{self, FromRow, values};
use laravel::http::NoContent;
use laravel::pagination::Paginator;
use laravel::prelude::*;
use serde::Serialize;

use super::files::attach_available;
use crate::actions::files::FileResource;
use crate::models::{Folder, StoredFile, User};

#[laravel::input]
#[validate(authenticated)]
pub struct AddFiles {
    #[validate(required, max_items(100), distinct, each(min_value(1)))]
    ids: Vec<u64>,
}

#[derive(Serialize)]
pub struct FolderMembershipUpdate {
    added_ids: Vec<u64>,
    remaining_ids: Vec<u64>,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
) -> laravel::Result<Json<Paginator<FileResource>>> {
    let folder = Folder::owned_or_fail(&user, id).await?;
    let files = folder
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
    Params((folder_id, file_id)): Params<(u64, u64)>,
) -> laravel::Result<NoContent> {
    let folder = Folder::owned_or_fail(&user, folder_id).await?;
    attach_available(folder.files(), &user, file_id).await?;

    Ok(NoContent)
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(folder_id): Params<u64>,
    Valid(input): Valid<AddFiles>,
) -> laravel::Result<Json<FolderMembershipUpdate>> {
    let result = db::transaction_with_attempts(5, async |_| {
        let folder = Folder::owned_or_fail(&user, folder_id).await?;
        let selected: Vec<SelectedFile> = db::table("stored_files")
            .select(["id", "is_deleting"])
            .filter(StoredFile::id.is_in(&input.ids) & StoredFile::user_id.eq(user.id))
            .lock_for_update()
            .get()
            .await?;
        if selected.len() != input.ids.len() {
            return Err(laravel::abort(404));
        }

        let deleting_ids: HashSet<_> = selected
            .into_iter()
            .filter(|file| file.is_deleting)
            .map(|file| file.id)
            .collect();
        let (added_ids, remaining_ids): (Vec<_>, Vec<_>) =
            input.ids.iter().copied().partition(|id| !deleting_ids.contains(id));
        let rows: Vec<_> = added_ids
            .iter()
            .map(|&file_id| values! { folder_id: folder.id, file_id: file_id })
            .collect();
        db::table("folder_file").insert_or_ignore(rows).await?;

        Ok(FolderMembershipUpdate {
            added_ids,
            remaining_ids,
        })
    })
    .await?;

    Ok(Json(result))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params((folder_id, file_id)): Params<(u64, u64)>,
) -> laravel::Result<NoContent> {
    let folder = Folder::owned_or_fail(&user, folder_id).await?;
    folder.files().detach(file_id).await?;

    Ok(NoContent)
}

#[derive(FromRow)]
struct SelectedFile {
    id: u64,
    is_deleting: bool,
}
