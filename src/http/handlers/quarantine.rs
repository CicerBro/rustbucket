use laravel::http::{Created, IntoResponse, NoContent, UploadedFile};
use laravel::inertia::{self, Page, props};
use laravel::pagination::Paginator;
use laravel::prelude::*;
use laravel::storage;
use laravel::validation::ValidatesRequest;
use serde::Serialize;

use crate::actions::files::FileResource;
use crate::actions::quarantine::{self, owned_by, reject};
use crate::models::{InstanceSetting, QuarantinedUpload, User};
use crate::support::file_categories::FileCategory;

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
    quarantine::store_guest(&input.file).await?;
    Ok(Created(Receipt { status: "pending" }))
}

pub async fn approve(
    Authenticated(owner): Authenticated<User>,
    Params(id): Params<u64>,
) -> laravel::Result<Created<FileResource>> {
    let file = quarantine::approve(id, Some(owner.id), owner.id).await?;
    Ok(Created(file.into()))
}

pub async fn admin_approve(
    Authenticated(admin): Authenticated<User>,
    Params(id): Params<u64>,
) -> laravel::Result<Created<FileResource>> {
    let file = quarantine::approve(id, None, admin.id).await?;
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
