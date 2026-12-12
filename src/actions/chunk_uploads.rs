use std::future::Future;
use std::time::{Duration, Instant};

use laravel::cache::{self, Lock};
use laravel::db;
use laravel::http::UploadedFile;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::storage;
use laravel::stream::{TryStreamExt, try_stream};
use laravel::time::Timestamp;
use laravel::validation::invalid;
use serde::Serialize;
use sha2::{Digest, Sha256};

use super::files::{self, NewStoredFile};
use crate::config::vault::Vault;
use crate::models::{StoredFile, UploadChunk, UploadSession, User};

pub(super) const CHUNK_SIZE: u64 = 4 * 1024 * 1024;
const MAX_ACTIVE_UPLOADS: u64 = 8;
const STAGING_DISK: &str = "staging";
const PRUNE_BATCH_SIZE: u64 = 100;
const PRUNE_TIME_LIMIT: Duration = Duration::from_secs(45);
const PRUNE_ITEM_TIMEOUT: Duration = Duration::from_secs(5);
const PRUNE_CURSOR: &str = "rustbucket:upload:prune-cursor";

#[derive(Serialize)]
pub struct UploadStatus {
    id: String,
    name: String,
    size: u64,
    is_public: bool,
    folder_id: Option<u64>,
    chunk_size: u64,
    chunk_count: u64,
    received_chunks: Vec<u64>,
    expires_at: Timestamp,
    completed: bool,
}

pub async fn start(
    user: &User,
    name: &str,
    size: u64,
    is_public: bool,
    folder_id: Option<u64>,
) -> laravel::Result<UploadStatus> {
    files::validate_upload_name(name)?;
    files::validate_upload_size(size)?;

    let lock = upload_lock(&format!("owner:{}", user.id))?;
    let session = lock
        .block(2.seconds())
        .get(async || {
            db::transaction_with_attempts(5, async |_| {
                let owner = User::query()
                    .filter(User::id.eq(user.id))
                    .lock_for_update()
                    .first_or_fail()
                    .await?;
                files::check_quota(&owner, size).await?;
                check_staging_budget(owner.id, size).await?;
                files::upload_folder(&owner, folder_id).await?;
                let active = UploadSession::query()
                    .filter(UploadSession::user_id.eq(user.id))
                    .filter(UploadSession::upload_request_id.is_null())
                    .filter(files::active_reservations())
                    .count()
                    .await?;

                if active >= MAX_ACTIVE_UPLOADS {
                    return Err(laravel::abort_with(
                        429,
                        "Finish or cancel an existing upload before starting another.",
                    ));
                }

                create!(UploadSession {
                    user_id: user.id,
                    folder_id,
                    identifier: files::new_identifier(),
                    name,
                    size,
                    is_public,
                    expires_at: laravel::now().plus(24.hours()),
                })
                .await
            })
            .await
        })
        .await?;

    Ok(upload_status(session, Vec::new()))
}

pub(super) async fn check_staging_budget(owner_id: u64, size: u64) -> laravel::Result<()> {
    let budget = laravel::config().section::<Vault>().max_staging_bytes_per_owner;
    if size > budget {
        invalid!(file => "The upload would exceed the temporary storage budget.");
    }

    let mut remaining = budget - size;
    let mut staged = UploadSession::query()
        .filter(UploadSession::user_id.eq(owner_id) & UploadSession::staging_released.eq(false))
        .cursor();
    while let Some(session) = staged.try_next().await? {
        if session.size > remaining {
            invalid!(file => "The upload would exceed the temporary storage budget.");
        }
        remaining -= session.size;
    }
    Ok(())
}

pub async fn status(user: &User, identifier: &str) -> laravel::Result<UploadStatus> {
    let session = active_upload(user, identifier).await?;
    let received_chunks = chunks(&session)
        .await?
        .into_iter()
        .map(|chunk| chunk.chunk_index)
        .collect();

    Ok(upload_status(session, received_chunks))
}

pub async fn put_chunk(user: &User, identifier: &str, index: u64, file: UploadedFile) -> laravel::Result<()> {
    mutate_upload(user, identifier, |session| write_chunk(session, index, file)).await
}

pub(super) async fn write_chunk(mut session: UploadSession, index: u64, file: UploadedFile) -> laravel::Result<()> {
    if session.completed_at.is_some() {
        return Err(laravel::abort_with(409, "This upload is complete."));
    }

    if index >= chunk_count(session.size) {
        invalid!(index => "Chunk index is outside the upload.");
    }

    let expected = chunk_size(session.size, index);
    if file.size() != expected {
        invalid!(file => format!("Expected a {expected}-byte chunk."));
    }

    let bytes = file.bytes().await?;
    let digest = hex::encode(Sha256::digest(&bytes));
    let existing = UploadChunk::query()
        .filter(UploadChunk::upload_session_id.eq(session.id))
        .filter(UploadChunk::chunk_index.eq(index))
        .first()
        .await?;

    if let Some(chunk) = &existing
        && chunk.digest != digest
    {
        return Err(laravel::abort_with(
            409,
            "Different content already exists at this index.",
        ));
    }

    // A cancelled disk write can still publish its chunk. The digest keeps accepted bytes immutable.
    let path = chunk_path(&session.identifier, index, &digest);
    let disk = storage::disk(STAGING_DISK)?;
    if existing.is_some() {
        if !disk.exists(&path).await? {
            disk.put(&path, bytes).await?;
        }
        return Ok(());
    }

    disk.put(&path, bytes).await?;

    if index == 0 {
        update!(session {
            mime_type: file.content_type(),
        })
        .await?;
    }

    create!(UploadChunk {
        upload_session_id: session.id,
        chunk_index: index,
        digest,
    })
    .await?;

    Ok(())
}

pub async fn complete(user: &User, identifier: &str) -> laravel::Result<StoredFile> {
    mutate_upload(user, identifier, async |mut session| {
        let file = match StoredFile::query()
            .filter(StoredFile::identifier.eq(&session.identifier))
            .filter(StoredFile::user_id.eq(user.id))
            .filter(StoredFile::is_deleting.eq(false))
            .first()
            .await?
        {
            Some(file) => {
                if session.completed_at.is_none() {
                    let now = laravel::now();
                    update!(session {
                        completed_at: now.timestamp(),
                        expires_at: now.plus(24.hours()),
                    })
                    .await?;
                }
                file
            }
            None if session.completed_at.is_some() => return Err(laravel::abort(404)),
            None => tokio::time::timeout(Duration::from_secs(8 * 60), assemble(user, &session))
                .await
                .map_err(|_| laravel::abort_with(503, "Upload completion timed out. Retry this request."))??,
        };

        clear_staging(&session).await?;

        Ok(file)
    })
    .await
}

pub async fn cancel(user: &User, identifier: &str) -> laravel::Result<()> {
    mutate_upload(user, identifier, async |mut session| {
        if session.completed_at.is_some() {
            return Err(laravel::abort_with(409, "This upload is complete."));
        }

        update!(session {
            expires_at: laravel::now()
        })
        .await?;
        discard(session).await
    })
    .await
}

pub async fn prune() -> laravel::Result<()> {
    let cutoff = laravel::now().timestamp();
    let cache = cache::store("database")?;
    let mut cursor: Option<(Timestamp, u64)> = cache.get(PRUNE_CURSOR).await?;
    let deadline = Instant::now() + PRUNE_TIME_LIMIT;

    'scan: while Instant::now() < deadline {
        let mut query = UploadSession::query()
            .filter(UploadSession::expires_at.le(cutoff))
            .filter(UploadSession::prune_after.is_null() | UploadSession::prune_after.le(cutoff));
        if let Some((expires_at, id)) = cursor {
            query = query.filter(
                UploadSession::expires_at.gt(expires_at)
                    | (UploadSession::expires_at.eq(expires_at) & UploadSession::id.gt(id)),
            );
        }
        let batch = query
            .order_by(UploadSession::expires_at.asc())
            .order_by(UploadSession::id.asc())
            .limit(PRUNE_BATCH_SIZE)
            .get();
        let Ok(batch) = tokio::time::timeout(deadline.saturating_duration_since(Instant::now()), batch).await else {
            break;
        };
        let batch = batch?;
        if batch.is_empty() {
            cursor = None;
            break;
        }
        for session in batch {
            if Instant::now() >= deadline {
                break 'scan;
            }
            if let Err(error) = prune_session(&session).await {
                laravel::report(error);
            }
            cursor = Some((session.expires_at, session.id));
        }
    }

    if let Some(cursor) = cursor {
        cache.put(PRUNE_CURSOR, cursor, 24.hours()).await?;
    } else {
        cache.forget(PRUNE_CURSOR).await?;
    }
    if let Ok(Err(error)) = tokio::time::timeout(Duration::from_secs(3), report_prune_backlog()).await {
        laravel::report(error);
    }
    Ok(())
}

async fn prune_session(session: &UploadSession) -> laravel::Result<()> {
    let lock = upload_lock(&session.identifier)?;
    let cleanup = lock.get(async || {
        if let Some(current) = UploadSession::find(session.id).await?
            && current.expires_at <= laravel::now().timestamp()
        {
            discard(current).await?;
        }
        Ok(())
    });
    let delay = match tokio::time::timeout(PRUNE_ITEM_TIMEOUT, cleanup).await {
        Ok(Ok(Some(()))) => return Ok(()),
        Ok(Ok(None)) => 5.minutes(),
        Ok(Err(error)) => {
            laravel::report(error);
            15.minutes()
        }
        Err(_) => {
            tracing::warn!(id = session.id, "Expired upload cleanup timed out");
            15.minutes()
        }
    };

    update!(UploadSession::query().filter(
        UploadSession::id.eq(session.id) & UploadSession::expires_at.eq(session.expires_at),
    ) {
        prune_after: laravel::now().plus(delay),
    })
    .await?;
    Ok(())
}

async fn report_prune_backlog() -> laravel::Result<()> {
    let now = laravel::now().timestamp();
    let chunk_size = CHUNK_SIZE;
    let Some(stats) = db::query!(
        "WITH expired AS (
            SELECT id, size, expires_at, staging_released FROM upload_sessions WHERE expires_at <= {now}
        )
        SELECT COUNT(*) AS expired_sessions, MIN(expires_at) AS oldest_expiry,
            (SELECT COALESCE(SUM(MIN(expired.size - upload_chunks.chunk_index * {chunk_size}, {chunk_size})), 0)
             FROM expired JOIN upload_chunks ON upload_chunks.upload_session_id = expired.id
             WHERE expired.staging_released = FALSE) AS recorded_staging_bytes
        FROM expired"
    )
    .select_one()
    .await?
    else {
        return Ok(());
    };
    let expired_sessions: i64 = stats.try_get("expired_sessions")?;
    let oldest_expiry: Option<Timestamp> = stats.try_get("oldest_expiry")?;
    let recorded_staging_bytes: i64 = stats.try_get("recorded_staging_bytes")?;
    let oldest_age_seconds = oldest_expiry.map(|expiry| now.as_second() - expiry.as_second());
    tracing::info!(
        expired_sessions,
        ?oldest_age_seconds,
        recorded_staging_bytes,
        "Expired upload backlog"
    );
    Ok(())
}

pub(super) async fn discard_session(session: UploadSession) -> laravel::Result<()> {
    upload_lock(&session.identifier)?
        .block(2.seconds())
        .get(async || {
            if let Some(session) = UploadSession::find(session.id).await? {
                discard(session).await?;
            }
            Ok(())
        })
        .await
}

async fn assemble(user: &User, session: &UploadSession) -> laravel::Result<StoredFile> {
    let source = staged_stream(session).await?;
    files::store_upload_session(
        user,
        NewStoredFile {
            name: &session.name,
            mime_type: session.mime_type.as_deref(),
            size: session.size,
            is_public: session.is_public,
            folder_id: session.folder_id,
            identifier: session.identifier.clone(),
        },
        source,
        session.id,
    )
    .await
}

pub(super) async fn staged_stream(
    session: &UploadSession,
) -> laravel::Result<impl laravel::stream::Stream<Item = laravel::Result<storage::Bytes>> + Send + 'static> {
    let received = chunks(session).await?;
    if received.len() as u64 != chunk_count(session.size) {
        return Err(laravel::abort_with(
            409,
            "Upload the missing chunks before completing the upload.",
        ));
    }

    let disk = storage::disk(STAGING_DISK)?;
    let identifier = session.identifier.clone();
    let size = session.size;
    Ok(try_stream! {
        for chunk in received {
            let path = chunk_path(&identifier, chunk.chunk_index, &chunk.digest);
            let stored_chunk = disk.read_stream(&path).await?;
            if stored_chunk.metadata.size != chunk_size(size, chunk.chunk_index) {
                Err(laravel::Error::from(std::io::Error::other("Staged chunk has an unexpected size")))?;
            }

            let mut stream = stored_chunk.stream;
            while let Some(bytes) = stream.try_next().await? {
                yield bytes;
            }
        }
    })
}

pub(super) async fn discard(session: UploadSession) -> laravel::Result<()> {
    clear_staging(&session).await?;
    if session.upload_request_id.is_some() && session.completed_at.is_none() {
        storage::disk("vault")?
            .delete(&format!("files/{}", session.identifier))
            .await?;
    }
    session.delete().await?;

    Ok(())
}

pub(super) async fn clear_staging(session: &UploadSession) -> laravel::Result<()> {
    storage::disk(STAGING_DISK)?
        .delete_directory(&staging_path(&session.identifier))
        .await?;
    if !session.staging_released {
        update!(UploadSession::query().filter(UploadSession::id.eq(session.id)) {
            staging_released: true,
        })
        .await?;
    }
    Ok(())
}

async fn mutate_upload<T, Operation, Pending>(user: &User, identifier: &str, operation: Operation) -> laravel::Result<T>
where
    Operation: FnOnce(UploadSession) -> Pending + Send,
    Pending: Future<Output = laravel::Result<T>> + Send,
    T: Send,
{
    if !valid_identifier(identifier) {
        return Err(laravel::abort(404));
    }

    upload_lock(identifier)?
        .block(2.seconds())
        .get(async || operation(active_upload(user, identifier).await?).await)
        .await
}

async fn active_upload(user: &User, identifier: &str) -> laravel::Result<UploadSession> {
    UploadSession::query()
        .filter(UploadSession::identifier.eq(identifier))
        .filter(UploadSession::user_id.eq(user.id))
        .filter(UploadSession::upload_request_id.is_null())
        .filter(UploadSession::expires_at.gt(Timestamp::from(laravel::now())))
        .first()
        .await?
        .or_abort(404)
}

async fn chunks(session: &UploadSession) -> laravel::Result<Vec<UploadChunk>> {
    UploadChunk::query()
        .filter(UploadChunk::upload_session_id.eq(session.id))
        .order_by(UploadChunk::chunk_index.asc())
        .get()
        .await
}

pub(super) fn valid_identifier(identifier: &str) -> bool {
    !identifier.is_empty()
        && identifier.len() <= 80
        && identifier
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
}

fn upload_lock(key: &str) -> laravel::Result<Lock> {
    session_lock(key, 10.minutes())
}

pub(super) fn session_lock(key: &str, duration: impl Into<laravel::time::Span>) -> laravel::Result<Lock> {
    Ok(cache::store("database")?.lock(&format!("rustbucket:upload:{key}"), duration.into()))
}

fn staging_path(identifier: &str) -> String {
    format!("uploads/{identifier}")
}

fn chunk_path(identifier: &str, index: u64, digest: &str) -> String {
    format!("{}/{index}-{digest}.part", staging_path(identifier))
}

pub(super) fn chunk_count(size: u64) -> u64 {
    size.div_ceil(CHUNK_SIZE)
}

fn chunk_size(size: u64, index: u64) -> u64 {
    CHUNK_SIZE.min(size - CHUNK_SIZE * index)
}

fn upload_status(session: UploadSession, received_chunks: Vec<u64>) -> UploadStatus {
    UploadStatus {
        id: session.identifier,
        name: session.name,
        size: session.size,
        is_public: session.is_public,
        folder_id: session.folder_id,
        chunk_size: CHUNK_SIZE,
        chunk_count: chunk_count(session.size),
        received_chunks,
        expires_at: session.expires_at,
        completed: session.completed_at.is_some(),
    }
}
