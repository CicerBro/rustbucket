use laravel::cache;
use laravel::db::{self, Condition};
use laravel::http::UploadedFile;
use laravel::model::{create, update};
use laravel::prelude::ToSpan;
use laravel::storage;
use laravel::validation::invalid;

use super::{files, pending_writes};
use crate::jobs::file_thumbnail;
use crate::models::{PendingVaultWrite, QuarantinedUpload, StoredFile, User};

const MAX_FILE_BYTES: u64 = 16 * 1024 * 1024;
const MAX_PENDING_BYTES: u64 = 1024 * 1024 * 1024;
const MAX_PENDING_FILES: u64 = 1_000;

pub fn owned_by(owner_id: Option<u64>) -> Condition {
    match owner_id {
        Some(id) => QuarantinedUpload::user_id.eq(id),
        None => QuarantinedUpload::user_id.is_null(),
    }
}

pub async fn store_guest(file: &UploadedFile) -> laravel::Result<()> {
    let size = file.size();
    let name = file.client_name();
    files::validate_upload_name(name)?;
    files::validate_upload_size(size)?;
    if size > MAX_FILE_BYTES {
        invalid!(file => "Guest files may be up to 16 MiB.");
    }
    let mime_type = file.content_type().unwrap_or("application/octet-stream");

    Box::pin(pending_writes::publish(
        Some(size),
        |storage_key| async move {
            file.store_as("files", &storage_key).disk("vault").await?;
            Ok(())
        },
        |storage_key| async move {
            create!(QuarantinedUpload {
                storage_key,
                name,
                mime_type,
                size
            })
            .await?;
            Ok(())
        },
    ))
    .await
}

pub(super) async fn check_guest_capacity(size: u64) -> laravel::Result<()> {
    let quarantined = QuarantinedUpload::query().filter(owned_by(None));
    let writing = PendingVaultWrite::query().filter(PendingVaultWrite::guest_size.is_not_null());
    let quarantined_bytes: Option<i64> = quarantined.clone().sum(QuarantinedUpload::size).await?;
    let reserved_bytes: Option<i64> = writing.clone().sum(PendingVaultWrite::guest_size).await?;
    let total_bytes =
        (quarantined_bytes.unwrap_or_default() as u64).saturating_add(reserved_bytes.unwrap_or_default() as u64);
    if size > MAX_PENDING_BYTES.saturating_sub(total_bytes)
        || quarantined.count().await? + writing.count().await? >= MAX_PENDING_FILES
    {
        return Err(laravel::abort_with(
            503,
            "The quarantine is full. Try again after an administrator reviews pending files.",
        ));
    }
    Ok(())
}

pub async fn approve(id: u64, owner_id: Option<u64>, recipient: u64) -> laravel::Result<StoredFile> {
    let file = db::transaction_with_attempts(5, async |_| {
        let owner = User::query()
            .filter(User::id.eq(recipient))
            .lock_for_update()
            .first_or_fail()
            .await?;
        let upload = QuarantinedUpload::query()
            .filter(QuarantinedUpload::id.eq(id) & QuarantinedUpload::is_rejecting.eq(false) & owned_by(owner_id))
            .lock_for_update()
            .first_or_fail()
            .await?;
        files::check_quota_with_reservation(
            &owner,
            upload.size,
            files::QuotaReservation::QuarantinedUpload(upload.id),
        )
        .await?;

        let file = create!(StoredFile {
            user_id: owner.id,
            identifier: files::new_identifier(),
            storage_key: &upload.storage_key,
            name: &upload.name,
            mime_type: &upload.mime_type,
            size: upload.size,
            is_public: false,
        })
        .await?;
        upload.delete().await?;
        Ok(file)
    })
    .await?;
    file_thumbnail::dispatch(&file).await;
    Ok(file)
}

pub async fn reject(id: u64, owner_id: Option<u64>) -> laravel::Result<()> {
    if !remove(id, owner_id).await? {
        return Err(laravel::abort(404));
    }

    Ok(())
}

pub(super) async fn discard(upload: QuarantinedUpload) -> laravel::Result<()> {
    remove(upload.id, upload.user_id).await.map(|_| ())
}

async fn remove(id: u64, owner_id: Option<u64>) -> laravel::Result<bool> {
    cache::store("database")?
        .lock(&format!("rustbucket:quarantine:{id}"), 2.minutes())
        .block(2.seconds())
        .get(async || {
            let upload = db::transaction_with_attempts(5, async |_| {
                let upload = QuarantinedUpload::query()
                    .filter(QuarantinedUpload::id.eq(id) & owned_by(owner_id))
                    .lock_for_update()
                    .first()
                    .await?;
                let Some(mut upload) = upload else {
                    return Ok(None);
                };
                if !upload.is_rejecting {
                    update!(upload {
                        is_rejecting: true,
                        deletion_started_at: laravel::now(),
                    })
                    .await?;
                }
                Ok(Some(upload))
            })
            .await?;
            let Some(upload) = upload else {
                return Ok(false);
            };

            storage::disk("vault")?.delete(&upload.storage_path()).await?;
            upload.delete().await?;
            Ok(true)
        })
        .await
}
