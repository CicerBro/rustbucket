use laravel::db::{self, Condition};
use laravel::model::update;
use laravel::storage;

use crate::models::QuarantinedUpload;

pub fn owned_by(owner_id: Option<u64>) -> Condition {
    match owner_id {
        Some(id) => QuarantinedUpload::user_id.eq(id),
        None => QuarantinedUpload::user_id.is_null(),
    }
}

pub async fn reject(id: u64, owner_id: Option<u64>) -> laravel::Result<()> {
    let upload = db::transaction_with_attempts(5, async |_| {
        let mut upload = QuarantinedUpload::query()
            .filter(QuarantinedUpload::id.eq(id) & owned_by(owner_id))
            .lock_for_update()
            .first_or_fail()
            .await?;
        update!(upload { is_rejecting: true }).await?;
        Ok(upload)
    })
    .await?;

    storage::disk("vault")?.delete(&upload.storage_path()).await?;
    upload.delete().await
}
