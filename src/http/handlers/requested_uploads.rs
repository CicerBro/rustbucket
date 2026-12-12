use laravel::http::{Created, IntoResponse, NoContent, UploadedFile};
use laravel::inertia::{self, props};
use laravel::prelude::*;

use crate::actions::upload_requests::{self, UploadStarted};

#[laravel::input]
#[validate(anyone)]
pub struct NewUpload {
    #[validate(required, max_length(255))]
    name: String,
    #[validate(required, min_value(1))]
    size: u64,
}

#[laravel::input]
#[validate(anyone)]
pub struct ChunkUpload {
    #[validate(required, max_length(32))]
    id: String,
    index: u64,
    #[validate(required)]
    file: UploadedFile,
}

#[laravel::input]
#[validate(anyone)]
pub struct UploadReference {
    #[validate(required, max_length(32))]
    id: String,
}

pub async fn show(Params(token): Params<String>) -> laravel::Result<Response> {
    let link = upload_requests::open_link(&token).await?;
    let max_file_bytes = upload_requests::max_file_bytes();
    let remaining_bytes = link.max_bytes.map(|limit| limit.saturating_sub(link.received_bytes));
    Ok(inertia::render(
        "RequestedUpload",
        props! {
            max_file_bytes,
            remaining_bytes,
            available => !link.is_full() && max_file_bytes > 0,
        },
    )
    .into_response()
    .with_headers([
        ("Cache-Control", "private, no-store"),
        ("Referrer-Policy", "no-referrer"),
    ]))
}

pub async fn store(
    Params(token): Params<String>,
    Valid(input): Valid<NewUpload>,
) -> laravel::Result<Created<UploadStarted>> {
    Ok(Created(upload_requests::start(&token, &input.name, input.size).await?))
}

pub async fn update(Params(token): Params<String>, Valid(input): Valid<ChunkUpload>) -> laravel::Result<NoContent> {
    upload_requests::put_chunk(&token, &input.id, input.index, input.file).await?;
    Ok(NoContent)
}

pub async fn complete(
    Params(token): Params<String>,
    Valid(input): Valid<UploadReference>,
) -> laravel::Result<NoContent> {
    upload_requests::complete(&token, &input.id).await?;
    Ok(NoContent)
}

pub async fn destroy(
    Params(token): Params<String>,
    Valid(input): Valid<UploadReference>,
) -> laravel::Result<NoContent> {
    upload_requests::cancel(&token, &input.id).await?;
    Ok(NoContent)
}
