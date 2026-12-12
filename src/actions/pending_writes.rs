use std::future::Future;
use std::time::Duration;

use laravel::db;
use laravel::model::{create, update};
use laravel::storage;
use laravel::time::{Dates, Timestamp, ToSpan};

use super::{chunk_uploads, files, quarantine};
use crate::models::{PendingVaultWrite, QuarantinedUpload, StoredFile, UploadSession};

const WRITE_TIMEOUT: Duration = Duration::from_secs(8 * 60);
const DELETE_TIMEOUT: Duration = Duration::from_secs(60);

pub(super) async fn publish<T: Send, Write, Register>(
    guest_size: Option<u64>,
    write: impl FnOnce(String) -> Write + Send,
    register: impl Fn(String) -> Register + Send + Sync,
) -> laravel::Result<T>
where
    Write: Future<Output = laravel::Result<()>> + Send,
    Register: Future<Output = laravel::Result<T>> + Send,
{
    let storage_key = files::new_identifier();
    chunk_uploads::session_lock(&storage_key, 10.minutes())?
        .block(2.seconds())
        .get(async || {
            if is_referenced(&storage_key).await? {
                return Err(std::io::Error::other("The vault key is already in use.").into());
            }
            let pending = Box::pin(reserve(&storage_key, guest_size)).await?;

            // A timed-out write may still publish, so leave its intent for the delayed sweep.
            tokio::time::timeout(WRITE_TIMEOUT, write(storage_key.clone()))
                .await
                .map_err(|_| laravel::abort_with(503, "Upload processing timed out. Try again."))??;

            let result = Box::pin(db::transaction_with_attempts(5, async |_| {
                let intent = PendingVaultWrite::query()
                    .filter(PendingVaultWrite::id.eq(pending.id) & PendingVaultWrite::reclaiming.eq(false))
                    .lock_for_update()
                    .first_or_fail()
                    .await?;
                let output = register(storage_key.clone()).await?;
                intent.delete().await?;
                Ok(output)
            }))
            .await;

            if result.is_err()
                && let Err(error) = recover(pending.id, None).await
            {
                laravel::report(error);
            }
            result
        })
        .await
}

async fn reserve(storage_key: &str, guest_size: Option<u64>) -> laravel::Result<PendingVaultWrite> {
    let Some(size) = guest_size else {
        return create!(PendingVaultWrite { storage_key }).await;
    };

    db::transaction_with_attempts(5, async |_| {
        quarantine::check_guest_capacity(size).await?;
        create!(PendingVaultWrite {
            storage_key,
            guest_size: size
        })
        .await
    })
    .await
}

pub async fn reconcile() -> laravel::Result<()> {
    let cutoff = laravel::now().minus(1.hour()).timestamp();
    let pending = PendingVaultWrite::query()
        .filter(PendingVaultWrite::updated_at.le(cutoff))
        .order_by(PendingVaultWrite::updated_at.asc())
        .order_by(PendingVaultWrite::id.asc())
        .limit(100)
        .get()
        .await?;

    for intent in pending {
        let result = chunk_uploads::session_lock(&intent.storage_key, 10.minutes())?
            .get(async || recover(intent.id, Some(cutoff)).await)
            .await;
        if let Err(error) = result {
            laravel::report(error);
        }
    }
    Ok(())
}

async fn recover(id: u64, cutoff: Option<Timestamp>) -> laravel::Result<()> {
    let intent = db::transaction_with_attempts(5, async |_| {
        let Some(mut intent) = PendingVaultWrite::query()
            .filter(PendingVaultWrite::id.eq(id))
            .lock_for_update()
            .first()
            .await?
        else {
            return Ok(None);
        };

        if cutoff.is_some_and(|cutoff| intent.updated_at > cutoff) {
            return Ok(None);
        }
        if is_referenced(&intent.storage_key).await? {
            intent.delete().await?;
            return Ok(None);
        }

        // A publisher cannot commit metadata after a cleanup claim, even if a lock expires.
        update!(intent {
            reclaiming: true,
            updated_at: laravel::now().timestamp()
        })
        .await?;
        Ok(Some(intent))
    })
    .await?;

    if let Some(intent) = intent {
        let disk = storage::disk("vault")?;
        let path = format!("files/{}", intent.storage_key);
        tokio::time::timeout(DELETE_TIMEOUT, disk.delete(&path)).await??;
        intent.delete().await?;
    }
    Ok(())
}

async fn is_referenced(storage_key: &str) -> laravel::Result<bool> {
    Ok(QuarantinedUpload::query()
        .filter(QuarantinedUpload::storage_key.eq(storage_key))
        .exists()
        .await?
        || StoredFile::query()
            .filter(StoredFile::storage_key.eq(storage_key))
            .exists()
            .await?
        || UploadSession::query()
            .filter(UploadSession::identifier.eq(storage_key) & UploadSession::upload_request_id.is_not_null())
            .exists()
            .await?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::InstanceSetting;
    use laravel::http::client::Attachment;
    use laravel::stream::TryStreamExt;
    use laravel::testing::prelude::*;
    use tokio::sync::oneshot;

    #[laravel::test(app = crate::testing::create)]
    async fn cancelled_publication_leaves_a_vault_write_for_recovery(app: Application) -> laravel::Result<()> {
        let vault = storage::fake("vault")?;
        let (stored, wrote) = oneshot::channel();
        let key = {
            let publication = std::pin::pin!(publish(
                None,
                |key| async move {
                    storage::disk("vault")?
                        .put(&format!("files/{key}"), "abandoned")
                        .await?;
                    stored.send(key).expect("test receiver remains open");
                    std::future::pending().await
                },
                |_| async { Ok(()) },
            ));
            tokio::select! {
                result = publication => panic!("publication unexpectedly finished: {result:?}"),
                key = wrote => key?,
            }
        };

        chunk_uploads::session_lock(&key, 10.minutes())?
            .block(2.seconds())
            .get(async || Ok(()))
            .await?;
        let path = format!("files/{key}");
        reconcile().await?;
        vault.assert_contents(&path, "abandoned").await;
        app.assert_database_count("pending_vault_writes", 1).await;

        app.travel(2.hours());
        reconcile().await?;
        reconcile().await?;
        vault.assert_missing(&path).await;
        app.assert_database_count("pending_vault_writes", 0).await;

        Ok(())
    }

    #[laravel::test(app = crate::testing::create)]
    async fn reconciliation_keeps_vault_writes_that_have_a_live_reference(app: Application) -> laravel::Result<()> {
        let vault = storage::fake("vault")?;
        let file = publish(
            None,
            |key| async move { storage::disk("vault")?.put(&format!("files/{key}"), "review").await },
            |key| async move {
                create!(QuarantinedUpload {
                    storage_key: key,
                    name: "review.txt",
                    mime_type: "text/plain",
                    size: 6,
                })
                .await
            },
        )
        .await?;
        app.assert_database_count("pending_vault_writes", 0).await;

        create!(PendingVaultWrite {
            storage_key: &file.storage_key
        })
        .await?;
        app.travel(2.hours());
        reconcile().await?;
        vault
            .assert_contents(&format!("files/{}", file.storage_key), "review")
            .await;
        app.assert_database_count("pending_vault_writes", 0).await;

        let owner = crate::models::User::factory().create().await?;
        let approved = crate::actions::quarantine::approve(file.id, None, owner.id).await?;
        create!(PendingVaultWrite {
            storage_key: &approved.storage_key
        })
        .await?;

        app.travel(2.hours());
        reconcile().await?;
        vault
            .assert_contents(&format!("files/{}", approved.storage_key), "review")
            .await;
        app.assert_database_count("stored_files", 1).await;
        app.assert_database_count("pending_vault_writes", 0).await;

        Ok(())
    }

    #[laravel::test(app = crate::testing::create)]
    async fn guests_cannot_write_past_quarantine_capacity_reserved_by_other_uploads(
        app: Application,
    ) -> laravel::Result<()> {
        let vault = storage::fake("vault")?;
        let mut settings = InstanceSetting::find_or_fail(InstanceSetting::ID).await?;
        update!(settings {
            guest_uploads_enabled: true
        })
        .await?;
        create!(PendingVaultWrite {
            storage_key: "pending-guest",
            guest_size: 1024 * 1024 * 1024 - 2
        })
        .await?;
        create!(QuarantinedUpload {
            storage_key: "prior-guest",
            name: "prior.txt",
            mime_type: "text/plain",
            size: 1
        })
        .await?;

        app.post("/uploads/guest")
            .attach("file", Attachment::from_data("ab", "guest.txt"))
            .await
            .assert_status(503);
        assert!(vault.files("files").try_next().await?.is_none());
        app.assert_database_count("pending_vault_writes", 1).await;

        app.post("/uploads/guest")
            .attach("file", Attachment::from_data("a", "guest.txt"))
            .await
            .assert_created();
        app.assert_database_count("quarantined_uploads", 2).await;
        app.assert_database_count("pending_vault_writes", 1).await;

        Ok(())
    }
}
