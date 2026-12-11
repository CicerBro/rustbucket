use laravel::db;
use laravel::http::{Created, IntoResponse, NoContent, UploadedFile};
use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::pagination::Paginator;
use laravel::prelude::*;
use laravel::storage;
use laravel::validation::{ValidatesRequest, invalid};
use serde::Serialize;

use crate::actions::files::{self, FileResource};
use crate::jobs::file_thumbnail;
use crate::models::{InstanceSetting, QuarantinedUpload, StoredFile, User};
use crate::support::file_categories::FileCategory;

const MAX_FILE_BYTES: u64 = 16 * 1024 * 1024;
const MAX_PENDING_BYTES: u64 = 1024 * 1024 * 1024;

#[laravel::input]
pub struct GuestUpload {
    #[validate(required, file)]
    file: UploadedFile,
}

impl ValidatesRequest for GuestUpload {
    async fn authorize(_: &Request) -> laravel::Result<bool> {
        let settings = InstanceSetting::find_or_fail(InstanceSetting::ID).await?;
        if !settings.guest_uploads_enabled {
            return Err(laravel::abort(404));
        }
        Ok(true)
    }
}

#[laravel::query]
pub struct Filters {
    #[validate(max_length(255))]
    q: Option<String>,
    category: Option<FileCategory>,
}

#[derive(Serialize)]
pub struct Receipt {
    status: &'static str,
}

pub async fn show() -> Page {
    inertia::render("Admin/Quarantine", props! {})
}

pub async fn index(Query(filters): Query<Filters>) -> laravel::Result<Json<Paginator<QuarantinedUpload>>> {
    let mut query = QuarantinedUpload::query();
    if let Some(name) = filters.q {
        query = query.filter(QuarantinedUpload::name.contains(name));
    }
    if let Some(category) = filters.category {
        query = query.filter(category.condition(QuarantinedUpload::mime_type, QuarantinedUpload::name));
    }
    let page = query.order_by(QuarantinedUpload::id.desc()).paginate(30).await?;
    Ok(Json(page.with_query_string()))
}

pub async fn download(Params(id): Params<u64>) -> laravel::Result<Response> {
    let upload = QuarantinedUpload::query()
        .filter(QuarantinedUpload::id.eq(id) & QuarantinedUpload::is_rejecting.eq(false))
        .first_or_fail()
        .await?;
    let disk = storage::disk("vault")?;
    Ok(disk
        .download(&upload.storage_path())?
        .name(&upload.name)
        .content_type("application/octet-stream")
        .into_response()
        .with_header("cache-control", "private, no-store")
        .with_header("x-content-type-options", "nosniff"))
}

pub async fn store(Valid(input): Valid<GuestUpload>) -> laravel::Result<Created<Receipt>> {
    let size = input.file.size();
    let name = input.file.client_name();
    files::validate_upload_name(name)?;
    files::validate_upload_size(size)?;
    if size > MAX_FILE_BYTES {
        invalid!(file => "Guest files may be up to 16 MiB.");
    }
    let storage_key = files::new_identifier();
    let disk = storage::disk("vault")?;
    let path = format!("files/{storage_key}");
    let mime_type = input.file.content_type().unwrap_or("application/octet-stream");

    let result = async {
        input.file.store_as("files", &storage_key).disk("vault").await?;
        db::transaction_with_attempts(5, async |_| {
            let pending: Option<i64> = QuarantinedUpload::query().sum(QuarantinedUpload::size).await?;
            if size > MAX_PENDING_BYTES.saturating_sub(pending.unwrap_or_default() as u64)
                || QuarantinedUpload::query().count().await? >= 1_000
            {
                return Err(laravel::abort_with(
                    503,
                    "The quarantine is full. Try again after an administrator reviews pending files.",
                ));
            }
            create!(QuarantinedUpload {
                storage_key: &storage_key,
                name,
                mime_type,
                size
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
    Ok(Created(Receipt { status: "pending" }))
}

pub async fn approve(
    Authenticated(admin): Authenticated<User>,
    Params(id): Params<u64>,
) -> laravel::Result<Created<FileResource>> {
    let file = db::transaction_with_attempts(5, async |_| {
        let upload = QuarantinedUpload::query()
            .filter(QuarantinedUpload::id.eq(id) & QuarantinedUpload::is_rejecting.eq(false))
            .lock_for_update()
            .first_or_fail()
            .await?;
        let owner = User::query()
            .filter(User::id.eq(admin.id))
            .lock_for_update()
            .first_or_fail()
            .await?;
        files::check_quota(&owner, upload.size).await?;

        // The blob already uses the vault's file path; changing ownership needs only one database transaction.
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
    Ok(Created(file.into()))
}

pub async fn destroy(Params(id): Params<u64>) -> laravel::Result<NoContent> {
    let upload = db::transaction_with_attempts(5, async |_| {
        let mut upload = QuarantinedUpload::query()
            .filter(QuarantinedUpload::id.eq(id))
            .lock_for_update()
            .first_or_fail()
            .await?;
        update!(upload { is_rejecting: true }).await?;
        Ok(upload)
    })
    .await?;

    storage::disk("vault")?.delete(&upload.storage_path()).await?;
    upload.delete().await?;
    Ok(NoContent)
}
