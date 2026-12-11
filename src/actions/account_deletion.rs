use laravel::db;
use laravel::model::update;

use super::{chunk_uploads, files};
use crate::models::{StoredFile, User};

pub async fn destroy(id: u64) -> laravel::Result<()> {
    let user = db::transaction_with_attempts(5, async |_| {
        let mut user = User::query()
            .filter(User::id.eq(id))
            .lock_for_update()
            .first_or_fail()
            .await?;
        if user.is_admin {
            return Err(laravel::abort_with(
                403,
                "Administrator accounts cannot be deleted here.",
            ));
        }
        if !user.is_deleting {
            update!(user { is_deleting: true }).await?;
        }
        Ok(user)
    })
    .await?;

    chunk_uploads::discard_for_user(id).await?;

    loop {
        let batch = StoredFile::query()
            .filter(StoredFile::user_id.eq(id))
            .order_by(StoredFile::id.asc())
            .limit(100)
            .get()
            .await?;
        if batch.is_empty() {
            break;
        }
        for file in batch {
            files::destroy(file).await?;
        }
    }

    user.delete().await
}
