use std::future::Future;
use std::time::Duration;

use laravel::db;
use laravel::http::UploadedFile;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::storage;
use laravel::time::Timestamp;
use laravel::validation::invalid;
use serde::Serialize;

use super::{chunk_uploads, files};
use crate::config::vault::Vault;
use crate::models::{QuarantinedUpload, UploadRequest, UploadSession, User};

const MAX_ACTIVE_UPLOADS: u64 = 8;
const COMPLETION_TIMEOUT: Duration = Duration::from_secs(90 * 60);

#[derive(Serialize)]
pub struct UploadStarted {
    id: String,
    chunk_size: u64,
}

pub fn max_file_bytes() -> u64 {
    laravel::config()
        .section::<Vault>()
        .upload_request_max_file_bytes
        .min(i64::MAX as u64 / MAX_ACTIVE_UPLOADS)
}

pub async fn start(token: &str, name: &str, size: u64) -> laravel::Result<UploadStarted> {
    files::validate_upload_name(name)?;
    if size > max_file_bytes() {
        invalid!(file => "This file exceeds the maximum size for upload requests.");
    }

    let link = open_link(token).await?;
    let session = db::transaction_with_attempts(5, async |_| {
        let owner = lock_owner(link.user_id).await?;
        let link = lock_link(link.id).await?;
        let now = laravel::now();
        let active = UploadSession::query()
            .filter(UploadSession::user_id.eq(owner.id) & UploadSession::upload_request_id.is_not_null())
            .filter(UploadSession::completed_at.is_null() & UploadSession::expires_at.gt(now.timestamp()));
        if active.clone().count().await? >= MAX_ACTIVE_UPLOADS {
            return Err(laravel::abort_with(
                429,
                "Too many uploads are in progress. Try again later.",
            ));
        }

        let reserved = active.clone().filter(UploadSession::upload_request_id.eq(link.id));
        check_capacity(&link, &reserved.get().await?, size)?;

        let staging_bytes: Option<i64> = active.sum(UploadSession::size).await?;
        let pending_bytes: Option<i64> = QuarantinedUpload::query()
            .filter(QuarantinedUpload::user_id.eq(owner.id))
            .sum(QuarantinedUpload::size)
            .await?;
        files::check_quota(
            &owner,
            (staging_bytes.unwrap_or_default() as u64)
                .saturating_add(pending_bytes.unwrap_or_default() as u64)
                .saturating_add(size)
                .min(i64::MAX as u64),
        )
        .await?;

        create!(UploadSession {
            user_id: owner.id,
            upload_request_id: link.id,
            identifier: files::new_identifier(),
            name,
            size,
            is_public: false,
            expires_at: now.plus(24.hours()).timestamp().min(link.expires_at),
        })
        .await
    })
    .await?;

    Ok(UploadStarted {
        id: session.identifier,
        chunk_size: chunk_uploads::CHUNK_SIZE,
    })
}

pub async fn put_chunk(token: &str, id: &str, index: u64, file: UploadedFile) -> laravel::Result<()> {
    with_session(token, id, |session| chunk_uploads::write_chunk(session, index, file)).await
}

pub async fn complete(token: &str, id: &str) -> laravel::Result<()> {
    with_session(token, id, async |session| {
        if session.completed_at.is_none() {
            let source = chunk_uploads::staged_stream(&session).await?;
            let disk = storage::disk("vault")?;
            let path = format!("files/{}", session.identifier);
            let result = async {
                tokio::time::timeout(
                    COMPLETION_TIMEOUT,
                    disk.write_stream(&path, files::verified_stream(source, session.size)),
                )
                .await
                .map_err(|_| laravel::abort_with(503, "Upload processing timed out. Try again."))??;

                db::transaction_with_attempts(5, async |_| {
                    let owner = lock_owner(session.user_id).await?;
                    let mut link = lock_link(session.upload_request_id.or_abort(404)?).await?;
                    let active = UploadSession::query()
                        .filter(
                            UploadSession::id.eq(session.id) & UploadSession::expires_at.gt(laravel::now().timestamp()),
                        )
                        .exists()
                        .await?;
                    if !active {
                        return Err(laravel::abort_with(410, "This upload has expired."));
                    }
                    check_capacity(&link, &[], session.size)?;

                    create!(QuarantinedUpload {
                        user_id: owner.id,
                        storage_key: &session.identifier,
                        name: &session.name,
                        mime_type: session.mime_type.as_deref().unwrap_or("application/octet-stream"),
                        size: session.size,
                    })
                    .await?;
                    let received_files = link.received_files + 1;
                    let received_bytes = link.received_bytes + session.size;
                    update!(link {
                        received_files,
                        received_bytes
                    })
                    .await?;
                    update!(UploadSession::query().filter(UploadSession::id.eq(session.id)) {
                        completed_at: laravel::now().timestamp()
                    })
                    .await?;
                    Ok(())
                })
                .await
            }
            .await;

            if let Err(error) = result {
                if let Err(cleanup_error) = disk.delete(&path).await {
                    laravel::report(cleanup_error);
                }
                return Err(error);
            }
        }

        if let Err(error) = chunk_uploads::clear_staging(&session).await {
            laravel::report(error);
        }
        Ok(())
    })
    .await
}

pub async fn cancel(token: &str, id: &str) -> laravel::Result<()> {
    with_session(token, id, async |mut session| {
        if session.completed_at.is_some() {
            return Err(laravel::abort_with(409, "This upload is complete."));
        }
        update!(session {
            expires_at: laravel::now()
        })
        .await?;
        chunk_uploads::discard(session).await
    })
    .await
}

pub async fn revoke(owner: &User, id: u64) -> laravel::Result<()> {
    db::transaction_with_attempts(5, async |_| {
        let mut link = UploadRequest::query()
            .filter(UploadRequest::user_id.eq(owner.id) & UploadRequest::id.eq(id))
            .lock_for_update()
            .first_or_fail()
            .await?;
        if link.revoked_at.is_none() {
            let now = laravel::now();
            update!(link {
                revoked_at: now.timestamp()
            })
            .await?;
            update!(UploadSession::query().filter(
                UploadSession::upload_request_id.eq(id) & UploadSession::completed_at.is_null()
            ) {
                expires_at: now.timestamp(),
            })
            .await?;
        }
        Ok(())
    })
    .await
}

pub async fn reactivate(owner: &User, id: u64, days: u32) -> laravel::Result<()> {
    db::transaction_with_attempts(5, async |_| {
        let mut link = UploadRequest::query()
            .filter(UploadRequest::user_id.eq(owner.id) & UploadRequest::id.eq(id))
            .lock_for_update()
            .first_or_fail()
            .await?;
        if !link.can_reactivate() {
            return Err(laravel::abort_with(
                409,
                "Only revoked links with remaining capacity can be reactivated.",
            ));
        }

        let signed_expires_at = link.signed_expires_at.unwrap_or(link.expires_at);
        update!(link {
            signed_expires_at,
            expires_at: laravel::now().plus(i64::from(days).days()),
            revoked_at: None::<Timestamp>,
        })
        .await?;
        Ok(())
    })
    .await
}

pub async fn open_link(token: &str) -> laravel::Result<UploadRequest> {
    let link = UploadRequest::query()
        .filter(UploadRequest::token.eq(token))
        .first_or_fail()
        .await?;
    check_open(&link)?;
    Ok(link)
}

async fn with_session<T, Operation, Pending>(token: &str, id: &str, operation: Operation) -> laravel::Result<T>
where
    Operation: FnOnce(UploadSession) -> Pending + Send,
    Pending: Future<Output = laravel::Result<T>> + Send,
    T: Send,
{
    if !chunk_uploads::valid_identifier(id) {
        return Err(laravel::abort(404));
    }

    chunk_uploads::session_lock(id, 2.hours())?
        .block(2.seconds())
        .get(async || {
            let link = open_link(token).await?;
            let session = UploadSession::query()
                .filter(UploadSession::identifier.eq(id) & UploadSession::upload_request_id.eq(link.id))
                .filter(UploadSession::expires_at.gt(laravel::now().timestamp()))
                .first_or_fail()
                .await?;
            operation(session).await
        })
        .await
}

async fn lock_owner(id: u64) -> laravel::Result<User> {
    User::query()
        .filter(User::id.eq(id) & User::is_deleting.eq(false))
        .lock_for_update()
        .first_or_fail()
        .await
}

async fn lock_link(id: u64) -> laravel::Result<UploadRequest> {
    let link = UploadRequest::query()
        .filter(UploadRequest::id.eq(id))
        .lock_for_update()
        .first_or_fail()
        .await?;
    check_open(&link)?;
    Ok(link)
}

fn check_open(link: &UploadRequest) -> laravel::Result<()> {
    if !link.is_open() {
        return Err(laravel::abort_with(
            410,
            "This upload link has expired or been revoked.",
        ));
    }
    Ok(())
}

fn check_capacity(link: &UploadRequest, reserved: &[UploadSession], size: u64) -> laravel::Result<()> {
    let files = link.received_files + reserved.len() as u64;
    let bytes = reserved
        .iter()
        .fold(link.received_bytes, |total, session| total.saturating_add(session.size));
    if files >= link.max_files.unwrap_or(i64::MAX as u64) {
        return Err(laravel::abort_with(409, "This link has reached its file count limit."));
    }
    if size > link.max_bytes.unwrap_or(i64::MAX as u64).saturating_sub(bytes) {
        return Err(laravel::abort_with(
            409,
            "This upload would exceed the total size limit across all files.",
        ));
    }
    Ok(())
}
