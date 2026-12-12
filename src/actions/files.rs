use laravel::db;
use laravel::model::{create, update};
use laravel::prelude::ToSpan;
use laravel::storage::{self, Bytes};
use laravel::stream::{Stream, TryStreamExt, try_stream};
use laravel::validation::invalid;
use serde::Serialize;
use uuid::Uuid;

use crate::config::vault::Vault;
use crate::jobs::file_thumbnail;
use crate::models::{Folder, InstanceSettings, StoredFile, User};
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
    validate_upload_name(upload.name)?;
    validate_upload_size(upload.size)?;
    upload_folder(owner, upload.folder_id).await?;

    let disk = storage::disk("vault")?;
    let storage_key = new_identifier();
    let path = format!("files/{storage_key}");
    let result = async {
        disk.write_stream(&path, verified_stream(source, upload.size)).await?;

        db::transaction_with_attempts(5, async |_| {
            let owner = User::query()
                .filter(User::id.eq(owner.id))
                .lock_for_update()
                .first_or_fail()
                .await?;
            check_quota(&owner, upload.size).await?;
            let folder = upload_folder(&owner, upload.folder_id).await?;

            let file = create!(StoredFile {
                user_id: owner.id,
                identifier: upload.identifier.clone(),
                storage_key: storage_key.clone(),
                name: upload.name,
                mime_type: upload.mime_type.unwrap_or("application/octet-stream"),
                size: upload.size,
                is_public: upload.is_public,
            })
            .await?;
            if let Some(folder) = folder {
                folder.files().attach(file.id).await?;
            }
            Ok(file)
        })
        .await
    }
    .await;

    match &result {
        Ok(file) => file_thumbnail::dispatch(file).await,
        Err(_) => {
            if let Err(error) = disk.delete(&path).await {
                laravel::report(error);
            }
        }
    }
    result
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
    file_thumbnail::file_lock(&file)?
        .block(2.seconds())
        .get(async || {
            let Some(mut file) = StoredFile::find(file.id).await? else {
                return Ok(());
            };
            let disk = storage::disk("vault")?;
            update!(file { is_deleting: true }).await?;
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

    let used: Option<i64> = StoredFile::query()
        .filter(StoredFile::user_id.eq(owner.id))
        .sum(StoredFile::size)
        .await?;
    let size = i64::try_from(size)?;
    if quota <= 0 || size > quota.saturating_sub(used.unwrap_or_default()) {
        invalid!(file => "The upload would exceed your storage quota.");
    }
    Ok(())
}
