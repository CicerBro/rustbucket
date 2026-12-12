use laravel::db;
use laravel::http::{IntoResponse, NoContent};
use laravel::model::update;
use laravel::prelude::*;
use serde_json::json;

use crate::actions::files;
use crate::models::{StoredFile, User};

const INLINE_DELETE_LIMIT: usize = 10;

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
    if count > INLINE_DELETE_LIMIT {
        db::transaction_with_attempts(5, async |_| {
            let selected =
                StoredFile::query().filter(StoredFile::id.is_in(&input.ids) & StoredFile::user_id.eq(owner.id));
            if selected.clone().lock_for_update().pluck(StoredFile::id).await?.len() != count {
                return Err(laravel::abort(404));
            }
            update!(selected.filter(StoredFile::is_deleting.eq(false)) {
                is_deleting: true,
                deletion_started_at: laravel::now(),
            })
            .await?;
            Ok(())
        })
        .await?;
        return Ok(NoContent.into_response());
    }

    let selected: Vec<(u64, String)> = db::table("stored_files")
        .select((StoredFile::id, StoredFile::storage_key))
        .filter(StoredFile::id.is_in(input.ids) & StoredFile::user_id.eq(owner.id))
        .order_by(StoredFile::id)
        .get()
        .await?;
    if selected.len() != count {
        return Err(laravel::abort(404));
    }

    let mut pending = selected.into_iter();
    while let Some((id, key)) = pending.next() {
        if let Err(error) = files::destroy_key(id, &key).await {
            laravel::report(error);
            let remaining_ids: Vec<_> = std::iter::once(id).chain(pending.map(|(id, _)| id)).collect();
            return Ok(Json(json!({ "remaining_ids": remaining_ids })).into_response());
        }
    }

    Ok(NoContent.into_response())
}
