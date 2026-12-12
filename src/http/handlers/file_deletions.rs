use laravel::http::{IntoResponse, NoContent};
use laravel::prelude::*;
use serde_json::json;

use crate::actions::files;
use crate::models::{StoredFile, User};

#[laravel::input]
#[validate(authenticated)]
pub struct DeleteFiles {
    #[validate(required, max_items(100), distinct, each(min_value(1)))]
    ids: Vec<u64>,
}

pub async fn destroy(
    Authenticated(owner): Authenticated<User>,
    Valid(input): Valid<DeleteFiles>,
) -> laravel::Result<Response> {
    let count = input.ids.len();
    let selected = StoredFile::query()
        .filter(StoredFile::id.is_in(input.ids) & StoredFile::user_id.eq(owner.id))
        .order_by(StoredFile::id)
        .get()
        .await?;
    if selected.len() != count {
        return Err(laravel::abort(404));
    }

    let mut pending = selected.into_iter();
    while let Some(file) = pending.next() {
        let id = file.id;
        if let Err(error) = files::destroy(file).await {
            laravel::report(error);
            let remaining_ids: Vec<_> = std::iter::once(id).chain(pending.map(|file| file.id)).collect();
            return Ok(Json(json!({ "remaining_ids": remaining_ids })).into_response());
        }
    }

    Ok(NoContent.into_response())
}
