use laravel::db;
use laravel::http::{Created, IntoResponse, NoContent, UploadedFile};
use laravel::inertia::{self, Page, props};
use laravel::model::create;
use laravel::pagination::Paginator;
use laravel::prelude::*;
use laravel::storage;
use laravel::validation::{ValidatesRequest, invalid};
use serde::Serialize;

use crate::actions::files::{self, FileResource};
use crate::actions::quarantine::{owned_by, reject};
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

pub async fn admin_show() -> Page {
    inertia::render("Admin/Quarantine", props! {})
}

pub async fn index(
    Authenticated(owner): Authenticated<User>,
    Query(filters): Query<Filters>,
) -> laravel::Result<Json<Paginator<QuarantinedUpload>>> {
    listing(filters, Some(owner.id)).await
}

pub async fn admin_index(Query(filters): Query<Filters>) -> laravel::Result<Json<Paginator<QuarantinedUpload>>> {
    listing(filters, None).await
}

async fn listing(filters: Filters, owner_id: Option<u64>) -> laravel::Result<Json<Paginator<QuarantinedUpload>>> {
    let mut query = QuarantinedUpload::query().filter(owned_by(owner_id));
    if let Some(name) = filters.q {
        query = query.filter(QuarantinedUpload::name.contains(name));
    }
    if let Some(category) = filters.category {
        query = query.filter(category.condition(QuarantinedUpload::mime_type, QuarantinedUpload::name));
    }
    let page = query.order_by(QuarantinedUpload::id.desc()).paginate(30).await?;
    Ok(Json(page.with_query_string()))
}

pub async fn download(Authenticated(owner): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<Response> {
    download_for(id, Some(owner.id)).await
}

pub async fn admin_download(Params(id): Params<u64>) -> laravel::Result<Response> {
    download_for(id, None).await
}

async fn download_for(id: u64, owner_id: Option<u64>) -> laravel::Result<Response> {
    let upload = QuarantinedUpload::query()
        .filter(QuarantinedUpload::id.eq(id) & QuarantinedUpload::is_rejecting.eq(false) & owned_by(owner_id))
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
            let anonymous = QuarantinedUpload::query().filter(owned_by(None));
            let pending: Option<i64> = anonymous.clone().sum(QuarantinedUpload::size).await?;
            if size > MAX_PENDING_BYTES.saturating_sub(pending.unwrap_or_default() as u64)
                || anonymous.count().await? >= 1_000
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
    Authenticated(owner): Authenticated<User>,
    Params(id): Params<u64>,
) -> laravel::Result<Created<FileResource>> {
    approve_for(id, Some(owner.id), owner.id).await
}

pub async fn admin_approve(
    Authenticated(admin): Authenticated<User>,
    Params(id): Params<u64>,
) -> laravel::Result<Created<FileResource>> {
    approve_for(id, None, admin.id).await
}

async fn approve_for(id: u64, owner_id: Option<u64>, recipient: u64) -> laravel::Result<Created<FileResource>> {
    let file = db::transaction_with_attempts(5, async |_| {
        let upload = QuarantinedUpload::query()
            .filter(QuarantinedUpload::id.eq(id) & QuarantinedUpload::is_rejecting.eq(false) & owned_by(owner_id))
            .lock_for_update()
            .first_or_fail()
            .await?;
        let owner = User::query()
            .filter(User::id.eq(recipient))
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

pub async fn destroy(Authenticated(owner): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<NoContent> {
    reject(id, Some(owner.id)).await?;
    Ok(NoContent)
}

pub async fn admin_destroy(Params(id): Params<u64>) -> laravel::Result<NoContent> {
    reject(id, None).await?;
    Ok(NoContent)
}
