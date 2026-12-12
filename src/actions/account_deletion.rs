use std::future::Future;
use std::time::Duration;

use laravel::db::{self, col, values};
use laravel::model::update;
use laravel::prelude::*;
use laravel::{cache, time::Timestamp};
use tokio::time::{Instant, timeout};

use super::{chunk_uploads, files, quarantine};
use crate::jobs::delete_account::DeleteAccount;
use crate::models::{QuarantinedUpload, StoredFile, UploadSession, User};

const INLINE_LIMIT: usize = 10;
const BATCH_SIZE: u64 = 32;
const BATCH_TIME: Duration = Duration::from_secs(20);
const ITEM_TIMEOUT: Duration = Duration::from_secs(15);

pub(crate) enum Deletion {
    Complete,
    Pending,
}

enum Progress {
    Complete,
    More,
    Deferred,
}

pub(crate) async fn destroy(id: u64) -> laravel::Result<Deletion> {
    db::transaction_with_attempts(5, async |_| {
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
            update!(user {
                is_deleting: true,
                deletion_started_at: laravel::now(),
            })
            .await?;
        }
        Ok(())
    })
    .await?;

    if !large_account(id).await? && matches!(resume(id, false).await?, Progress::Complete) {
        return Ok(Deletion::Complete);
    }

    if let Err(error) = DeleteAccount::enqueue(id).await {
        laravel::report(error);
    }
    Ok(Deletion::Pending)
}

pub(crate) async fn work(id: u64) -> laravel::Result<()> {
    if matches!(resume(id, true).await?, Progress::More) {
        DeleteAccount::enqueue(id).await?;
    }
    Ok(())
}

pub async fn reconcile() -> laravel::Result<()> {
    report_pending("stored_files", "is_deleting").await?;
    report_pending("quarantined_uploads", "is_rejecting").await?;
    report_pending("users", "is_deleting").await?;

    let now = Timestamp::from(laravel::now());
    let files = StoredFile::query()
        .filter(StoredFile::is_deleting.eq(true))
        .filter(StoredFile::deletion_retry_at.is_null() | StoredFile::deletion_retry_at.le(now))
        .order_by(StoredFile::deletion_retry_at.asc())
        .order_by(StoredFile::id.asc())
        .limit(BATCH_SIZE)
        .get()
        .await?;
    let uploads = QuarantinedUpload::query()
        .filter(QuarantinedUpload::is_rejecting.eq(true))
        .filter(QuarantinedUpload::deletion_retry_at.is_null() | QuarantinedUpload::deletion_retry_at.le(now))
        .order_by(QuarantinedUpload::deletion_retry_at.asc())
        .order_by(QuarantinedUpload::id.asc())
        .limit(BATCH_SIZE)
        .get()
        .await?;
    let accounts = User::query()
        .filter(User::is_deleting.eq(true) & User::is_admin.eq(false))
        .filter(User::deletion_retry_at.is_null() | User::deletion_retry_at.le(now))
        .order_by(User::deletion_retry_at.asc())
        .order_by(User::id.asc())
        .limit(4)
        .pluck(User::id)
        .await?;

    let deadline = Instant::now() + BATCH_TIME;
    for file in files {
        if let Err(error) = remove_file(file).await {
            laravel::report(error);
        }
        if Instant::now() >= deadline {
            break;
        }
    }

    let deadline = Instant::now() + BATCH_TIME;
    for upload in uploads {
        if let Err(error) = remove_quarantined_upload(upload).await {
            laravel::report(error);
        }
        if Instant::now() >= deadline {
            break;
        }
    }

    let deadline = Instant::now() + BATCH_TIME;
    for id in accounts {
        if let Err(error) = work(id).await {
            laravel::report(error);
        }
        if Instant::now() >= deadline {
            break;
        }
    }

    Ok(())
}

async fn large_account(id: u64) -> laravel::Result<bool> {
    let limit = INLINE_LIMIT as u64 + 1;
    let files = StoredFile::query()
        .filter(StoredFile::user_id.eq(id))
        .limit(limit)
        .pluck(StoredFile::id)
        .await?
        .len();
    if files > INLINE_LIMIT {
        return Ok(true);
    }

    let quarantine = QuarantinedUpload::query()
        .filter(quarantine::owned_by(Some(id)))
        .limit(limit)
        .pluck(QuarantinedUpload::id)
        .await?
        .len();
    if files + quarantine > INLINE_LIMIT {
        return Ok(true);
    }

    let uploads = UploadSession::query()
        .filter(UploadSession::user_id.eq(id))
        .limit(limit)
        .pluck(UploadSession::id)
        .await?
        .len();
    Ok(files + quarantine + uploads > INLINE_LIMIT)
}

async fn resume(id: u64, respect_backoff: bool) -> laravel::Result<Progress> {
    cache::store("database")?
        .lock(&format!("rustbucket:account-deletion:{id}"), 2.minutes())
        .block(2.seconds())
        .get(async || {
            let Some(user) = User::query()
                .filter(User::id.eq(id) & User::is_deleting.eq(true) & User::is_admin.eq(false))
                .first()
                .await?
            else {
                return Ok(Progress::Complete);
            };

            let now = Timestamp::from(laravel::now());
            if respect_backoff && user.deletion_retry_at.is_some_and(|retry_at| retry_at > now) {
                return Ok(Progress::Deferred);
            }

            let result = Box::pin(cleanup_batch(id, respect_backoff.then_some(now))).await;
            match &result {
                Ok(Progress::More) => schedule_account_retry(id, now).await?,
                Ok(Progress::Deferred) => {
                    schedule_account_retry(id, Timestamp::from(laravel::now() + 30.seconds())).await?;
                }
                Ok(Progress::Complete) => {}
                Err(_) => defer("users", "is_deleting", id, user.deletion_attempts).await?,
            }
            result
        })
        .await
}

async fn cleanup_batch(id: u64, available_at: Option<Timestamp>) -> laravel::Result<Progress> {
    let deadline = Instant::now() + BATCH_TIME;
    let mut failure = None;
    let mut has_more;

    let sessions = UploadSession::query()
        .filter(UploadSession::user_id.eq(id))
        .order_by(UploadSession::id.asc())
        .limit(BATCH_SIZE)
        .get()
        .await?;
    has_more = sessions.len() as u64 == BATCH_SIZE;
    for session in sessions {
        if let Err(error) = remove_with_timeout(chunk_uploads::discard_session(session)).await {
            failure.get_or_insert(error);
        }
        if Instant::now() >= deadline {
            return failure.map_or(Ok(Progress::More), Err);
        }
    }

    let uploads =
        QuarantinedUpload::query()
            .filter(quarantine::owned_by(Some(id)))
            .filter(available_at.map(|now| {
                QuarantinedUpload::deletion_retry_at.is_null() | QuarantinedUpload::deletion_retry_at.le(now)
            }))
            .order_by(QuarantinedUpload::id.asc())
            .limit(BATCH_SIZE)
            .get()
            .await?;
    has_more |= uploads.len() as u64 == BATCH_SIZE;
    for upload in uploads {
        if let Err(error) = remove_quarantined_upload(upload).await {
            failure.get_or_insert(error);
        }
        if Instant::now() >= deadline {
            return failure.map_or(Ok(Progress::More), Err);
        }
    }

    let files = StoredFile::query()
        .filter(StoredFile::user_id.eq(id))
        .filter(available_at.map(|now| StoredFile::deletion_retry_at.is_null() | StoredFile::deletion_retry_at.le(now)))
        .order_by(StoredFile::id.asc())
        .limit(BATCH_SIZE)
        .get()
        .await?;
    has_more |= files.len() as u64 == BATCH_SIZE;
    for file in files {
        if let Err(error) = remove_file(file).await {
            failure.get_or_insert(error);
        }
        if Instant::now() >= deadline {
            return failure.map_or(Ok(Progress::More), Err);
        }
    }

    if let Some(error) = failure {
        return Err(error);
    }
    if has_more {
        return Ok(Progress::More);
    }

    finish_if_empty(id).await
}

async fn finish_if_empty(id: u64) -> laravel::Result<Progress> {
    db::transaction_with_attempts(5, async |_| {
        let Some(user) = User::query()
            .filter(User::id.eq(id) & User::is_deleting.eq(true) & User::is_admin.eq(false))
            .lock_for_update()
            .first()
            .await?
        else {
            return Ok(Progress::Complete);
        };
        if UploadSession::query()
            .filter(UploadSession::user_id.eq(id))
            .exists()
            .await?
            || StoredFile::query().filter(StoredFile::user_id.eq(id)).exists().await?
            || QuarantinedUpload::query()
                .filter(quarantine::owned_by(Some(id)))
                .exists()
                .await?
        {
            return Ok(Progress::Deferred);
        }
        user.delete().await?;
        Ok(Progress::Complete)
    })
    .await
}

async fn remove_file(file: StoredFile) -> laravel::Result<()> {
    let (id, attempts) = (file.id, file.deletion_attempts);
    let result = remove_with_timeout(files::destroy(file)).await;
    if result.is_err() {
        defer("stored_files", "is_deleting", id, attempts).await?;
    }
    result
}

async fn remove_quarantined_upload(upload: QuarantinedUpload) -> laravel::Result<()> {
    let (id, attempts) = (upload.id, upload.deletion_attempts);
    let result = remove_with_timeout(quarantine::discard(upload)).await;
    if result.is_err() {
        defer("quarantined_uploads", "is_rejecting", id, attempts).await?;
    }
    result
}

async fn remove_with_timeout(operation: impl Future<Output = laravel::Result<()>>) -> laravel::Result<()> {
    timeout(ITEM_TIMEOUT, operation)
        .await
        .map_err(|error| std::io::Error::new(std::io::ErrorKind::TimedOut, error))?
}

async fn defer(table: &str, state: &str, id: u64, attempts: u32) -> laravel::Result<()> {
    let delay = (30_i64 << attempts.min(5)).min(900).seconds();
    db::table(table)
        .filter(col("id").eq(id) & col(state).eq(true) & col("deletion_attempts").eq(attempts))
        .update(values! {
            deletion_attempts: attempts.saturating_add(1),
            deletion_retry_at: Timestamp::from(laravel::now() + delay),
        })
        .await?;
    Ok(())
}

async fn schedule_account_retry(id: u64, retry_at: Timestamp) -> laravel::Result<()> {
    db::table("users")
        .filter(col("id").eq(id) & col("is_deleting").eq(true))
        .update(values! {
            deletion_attempts: 0_u32,
            deletion_retry_at: retry_at,
        })
        .await?;
    Ok(())
}

async fn report_pending(table: &str, state: &str) -> laravel::Result<()> {
    let summary: Option<(u64, Option<Timestamp>)> = db::table(table)
        .filter(col(state).eq(true))
        .select((
            col("*").count(),
            db::raw!("min(coalesce(deletion_started_at, updated_at))"),
        ))
        .first()
        .await?;
    if let Some((count, Some(oldest))) = summary {
        let oldest_pending_seconds = laravel::now()
            .timestamp()
            .as_second()
            .saturating_sub(oldest.as_second());
        tracing::info!(table, count, oldest_pending_seconds, "Deletion cleanup pending");
    }
    Ok(())
}
