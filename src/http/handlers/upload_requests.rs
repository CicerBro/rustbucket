use laravel::http::{IntoResponse, NoContent};
use laravel::inertia::{self, props};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde::Serialize;

use super::requested_uploads;
use crate::actions::upload_requests;
use crate::models::{UploadRequest, User};

const MIB: u64 = 1024 * 1024;
const DEFAULT_LIFETIME_DAYS: u32 = 7;

#[laravel::input]
#[validate(authenticated)]
pub struct NewUploadRequest {
    #[validate(max_length(120))]
    name: Option<String>,
    #[validate(min_value(1), max_value(36500))]
    lifetime_days: Option<u32>,
    #[validate(min_value(1))]
    max_files: Option<u32>,
    // Keep the byte conversion within the database's signed integer range.
    #[validate(min_value(1), max_value(8_796_093_022_207))]
    max_total_mib: Option<u64>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct UploadRequestName {
    #[validate(max_length(120))]
    name: Option<String>,
}

#[derive(Serialize)]
struct UploadLink {
    id: u64,
    name: Option<String>,
    expires_at: Timestamp,
    max_files: Option<u64>,
    max_bytes: Option<u64>,
    received_files: u64,
    received_bytes: u64,
    status: &'static str,
    url: Option<String>,
    can_reactivate: bool,
}

pub async fn index(Authenticated(owner): Authenticated<User>) -> laravel::Result<Response> {
    let links = UploadRequest::query()
        .filter(UploadRequest::user_id.eq(owner.id))
        .order_by(UploadRequest::id.desc())
        .paginate(20)
        .await?
        .map(|link| {
            let status = if link.revoked_at.is_some() {
                "revoked"
            } else if !link.is_open() {
                "expired"
            } else if link.is_full() {
                "full"
            } else {
                "active"
            };
            let url = (status == "active")
                .then(|| {
                    let signed_expires_at = link.signed_expires_at.unwrap_or(link.expires_at);
                    laravel::url::temporary_signed_route(requested_uploads::show, signed_expires_at, &link.token)
                })
                .transpose()?;
            let can_reactivate = link.can_reactivate();
            Ok(UploadLink {
                id: link.id,
                name: link.name,
                expires_at: link.expires_at,
                max_files: link.max_files,
                max_bytes: link.max_bytes,
                received_files: link.received_files,
                received_bytes: link.received_bytes,
                status,
                url,
                can_reactivate,
            })
        });
    let (current_page, last_page) = (links.current_page(), links.last_page());
    let data = links.into_items().into_iter().collect::<laravel::Result<Vec<_>>>()?;

    Ok(inertia::render(
        "UploadRequests",
        props! {
            links => data,
            current_page,
            last_page,
            default_lifetime_days => DEFAULT_LIFETIME_DAYS,
        },
    )
    .into_response()
    .with_headers([
        ("Cache-Control", "private, no-store"),
        ("Referrer-Policy", "no-referrer"),
    ]))
}

pub async fn store(
    Authenticated(owner): Authenticated<User>,
    Valid(input): Valid<NewUploadRequest>,
) -> laravel::Result<Redirect> {
    let token = laravel::str::random(40);
    let days = i64::from(input.lifetime_days.unwrap_or(DEFAULT_LIFETIME_DAYS));
    let expires_at = laravel::now().plus(days.days());
    laravel::url::temporary_signed_route(requested_uploads::show, &expires_at, &token)?;
    create!(UploadRequest {
        user_id: owner.id,
        token,
        name: input.name,
        expires_at,
        max_files: input.max_files.map(u64::from),
        max_bytes: input.max_total_mib.map(|mib| mib * MIB),
    })
    .await?;

    Ok(Redirect::to("/dashboard/upload-requests"))
}

pub async fn destroy(Authenticated(owner): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<NoContent> {
    upload_requests::revoke(&owner, id).await?;
    Ok(NoContent)
}

pub async fn update(
    Authenticated(owner): Authenticated<User>,
    Params(id): Params<u64>,
    Valid(input): Valid<UploadRequestName>,
) -> laravel::Result<Redirect> {
    let mut link = UploadRequest::query()
        .filter(UploadRequest::user_id.eq(owner.id) & UploadRequest::id.eq(id))
        .first_or_fail()
        .await?;
    update!(link { name: input.name }).await?;
    Ok(Redirect::to("/dashboard/upload-requests"))
}
