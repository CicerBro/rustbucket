use std::future::Future;
use std::pin::Pin;

use laravel::db::Condition;
use laravel::model::{create, update};
use laravel::storage::{self, Bytes};
use laravel::stream::{Stream, TryStreamExt, try_stream};
use laravel::time::{Dates, ToSpan};
use laravel::validation::invalid;
use serde::Serialize;
use uuid::Uuid;

use super::pending_writes;
use crate::config::vault::Vault;
use crate::jobs::file_thumbnail;
use crate::models::{Folder, InstanceSettings, QuarantinedUpload, StoredFile, UploadSession, User};
use crate::support::file_categories::PreviewKind;

pub struct NewStoredFile<'a> {
    pub name: &'a str,
    pub mime_type: Option<&'a str>,
    pub size: u64,
    pub is_public: bool,
    pub folder_id: Option<u64>,
    pub identifier: String,
}

#[derive(Serialize)]
pub struct FileResource {
    #[serde(flatten)]
    file: StoredFile,
    url: Option<String>,
    preview_kind: Option<PreviewKind>,
}

impl From<StoredFile> for FileResource {
    fn from(file: StoredFile) -> Self {
        let url = file.shared_url();
        let preview_kind = PreviewKind::for_mime_type(&file.mime_type);
        Self {
            file,
            url,
            preview_kind,
        }
    }
}

pub fn new_identifier() -> String {
    Uuid::new_v4().simple().to_string()
}

pub fn validate_upload_size(size: u64) -> laravel::Result<()> {
    let max = laravel::config().section::<Vault>().max_file_bytes.min(i64::MAX as u64);
    if size > max {
        invalid!(file => format!("The file may not be larger than {max} bytes."));
    }
    Ok(())
}

pub fn validate_upload_name(name: &str) -> laravel::Result<()> {
    if matches!(name.trim(), "" | "." | "..")
        || name.chars().count() > 255
        || name
            .chars()
            .any(|character| character.is_control() || matches!(character, '/' | '\\'))
    {
        invalid!(name => "Provide a filename of at most 255 characters without path separators or control characters.");
    }
    Ok(())
}

pub async fn store<S>(owner: &User, upload: NewStoredFile<'_>, source: S) -> laravel::Result<StoredFile>
where
    S: Stream<Item = laravel::Result<Bytes>> + Send + 'static,
{
    store_with_session(owner, upload, source, None).await
}

pub(crate) async fn store_upload_session<S>(
    owner: &User,
    upload: NewStoredFile<'_>,
    source: S,
    session_id: u64,
) -> laravel::Result<StoredFile>
where
    S: Stream<Item = laravel::Result<Bytes>> + Send + 'static,
{
    store_with_session(owner, upload, source, Some(session_id)).await
}

async fn store_with_session<S>(
    owner: &User,
    upload: NewStoredFile<'_>,
    source: S,
    session_id: Option<u64>,
) -> laravel::Result<StoredFile>
where
    S: Stream<Item = laravel::Result<Bytes>> + Send + 'static,
{
    validate_upload_name(upload.name)?;
    validate_upload_size(upload.size)?;
    upload_folder(owner, upload.folder_id).await?;

    let disk = storage::disk("vault")?;
    let upload = &upload;
    let publication: Pin<Box<dyn Future<Output = laravel::Result<StoredFile>> + Send + '_>> =
        Box::pin(pending_writes::publish(
            None,
            |storage_key| async move {
                disk.write_stream(&format!("files/{storage_key}"), verified_stream(source, upload.size))
                    .await
            },
            |storage_key| async move {
                let owner = User::query()
                    .filter(User::id.eq(owner.id))
                    .lock_for_update()
                    .first_or_fail()
                    .await?;
                let session = if let Some(id) = session_id {
                    let session = UploadSession::query()
                        .filter(UploadSession::id.eq(id))
                        .filter(UploadSession::user_id.eq(owner.id))
                        .filter(UploadSession::identifier.eq(&upload.identifier))
                        .filter(UploadSession::upload_request_id.is_null())
                        .filter(UploadSession::completed_at.is_null())
                        .filter(UploadSession::expires_at.gt(laravel::now().timestamp()))
                        .lock_for_update()
                        .first_or_fail()
                        .await?;
                    check_quota_with_reservation(&owner, upload.size, QuotaReservation::UploadSession(id)).await?;
                    Some(session)
                } else {
                    check_quota(&owner, upload.size).await?;
                    None
                };
                let folder = upload_folder(&owner, upload.folder_id).await?;

                let file = create!(StoredFile {
                    user_id: owner.id,
                    identifier: &upload.identifier,
                    storage_key,
                    name: upload.name,
                    mime_type: upload.mime_type.unwrap_or("application/octet-stream"),
                    size: upload.size,
                    is_public: upload.is_public,
                })
                .await?;
                if let Some(folder) = folder {
                    folder.files().attach(file.id).await?;
                }
                if let Some(mut session) = session {
                    let now = laravel::now();
                    update!(session {
                        completed_at: now.timestamp(),
                        expires_at: now.plus(24.hours()),
                    })
                    .await?;
                }
                Ok(file)
            },
        ));
    let file = publication.await?;

    file_thumbnail::dispatch(&file).await;
    Ok(file)
}

pub(crate) async fn upload_folder(owner: &User, folder_id: Option<u64>) -> laravel::Result<Option<Folder>> {
    let Some(folder_id) = folder_id else {
        return Ok(None);
    };
    let folder = Folder::query()
        .filter(Folder::id.eq(folder_id) & Folder::user_id.eq(owner.id))
        .first()
        .await?;
    if folder.is_none() {
        invalid!(folder_id => "This folder is unavailable. Select another destination and upload the file again.");
    }
    Ok(folder)
}

pub async fn destroy(file: StoredFile) -> laravel::Result<()> {
    destroy_key(file.id, &file.storage_key).await
}

pub(crate) async fn destroy_key(id: u64, storage_key: &str) -> laravel::Result<()> {
    file_thumbnail::file_lock(storage_key)?
        .block(2.seconds())
        .get(async || {
            let Some(mut file) = StoredFile::query()
                .filter(StoredFile::id.eq(id) & StoredFile::storage_key.eq(storage_key))
                .first()
                .await?
            else {
                return Ok(());
            };
            if !file.is_deleting {
                update!(file {
                    is_deleting: true,
                    deletion_started_at: laravel::now(),
                })
                .await?;
            }
            let disk = storage::disk("vault")?;
            disk.delete(&file_thumbnail::storage_path(&file)).await?;
            disk.delete(&file.storage_path()).await?;
            file.delete().await?;
            Ok(())
        })
        .await
}

pub(super) fn verified_stream(
    source: impl Stream<Item = laravel::Result<Bytes>>,
    mut remaining: u64,
) -> impl Stream<Item = laravel::Result<Bytes>> {
    try_stream! {
        let mut source = std::pin::pin!(source);
        while let Some(bytes) = source.try_next().await? {
            remaining = remaining.checked_sub(bytes.len() as u64).ok_or_else(upload_size_mismatch)?;
            yield bytes;
        }
        if remaining != 0 {
            Err(upload_size_mismatch())?;
        }
    }
}

fn upload_size_mismatch() -> laravel::Error {
    std::io::Error::other("Upload stream does not match the recorded file size.").into()
}

pub(crate) async fn check_quota(owner: &User, size: u64) -> laravel::Result<()> {
    check_quota_with_reservation(owner, size, QuotaReservation::None).await
}

pub(crate) enum QuotaReservation {
    None,
    UploadSession(u64),
    QuarantinedUpload(u64),
}

pub(crate) async fn check_quota_with_reservation(
    owner: &User,
    size: u64,
    reservation: QuotaReservation,
) -> laravel::Result<()> {
    if owner.is_deleting {
        return Err(laravel::abort_with(409, "This account is being deleted."));
    }

    let quota = match owner.quota_bytes {
        Some(quota) => Some(quota),
        None => InstanceSettings::default_quota_bytes().await?,
    };
    let Some(quota) = quota else {
        return Ok(());
    };

    let committed: Option<i64> = StoredFile::query()
        .filter(StoredFile::user_id.eq(owner.id))
        .sum(StoredFile::size)
        .await?;

    let mut pending = QuarantinedUpload::query().filter(QuarantinedUpload::user_id.eq(owner.id));
    if let QuotaReservation::QuarantinedUpload(id) = reservation {
        pending = pending.filter(QuarantinedUpload::id.ne(id));
    }
    let pending: Option<i64> = pending.sum(QuarantinedUpload::size).await?;

    let mut active = UploadSession::query().filter(UploadSession::user_id.eq(owner.id) & active_reservations());
    if let QuotaReservation::UploadSession(id) = reservation {
        active = active.filter(UploadSession::id.ne(id));
    }
    let used = active.pluck(UploadSession::size).await?.into_iter().fold(
        (committed.unwrap_or_default() as u64).saturating_add(pending.unwrap_or_default() as u64),
        u64::saturating_add,
    );

    if quota <= 0 || used.saturating_add(size) > quota as u64 {
        invalid!(file => "The upload would exceed your storage quota.");
    }
    Ok(())
}

pub(super) fn active_reservations() -> Condition {
    UploadSession::completed_at.is_null() & UploadSession::expires_at.gt(laravel::now().timestamp())
}
