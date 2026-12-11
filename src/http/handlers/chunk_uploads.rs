use laravel::http::UploadedFile;
use laravel::prelude::*;

use crate::actions::chunk_uploads::{self, UploadStatus};
use crate::actions::files::FileResource;
use crate::models::User;

#[laravel::input]
#[validate(authenticated)]
pub struct NewUpload {
    #[validate(required, max_length(255))]
    name: String,
    #[validate(required, min_value(1))]
    size: u64,
    is_public: Option<bool>,
    folder_id: Option<u64>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ChunkUpload {
    #[validate(required)]
    file: UploadedFile,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<NewUpload>,
) -> laravel::Result<(StatusCode, Json<UploadStatus>)> {
    let upload = chunk_uploads::start(
        &user,
        &input.name,
        input.size,
        input.is_public.unwrap_or(true),
        input.folder_id,
    )
    .await?;

    Ok((StatusCode::CREATED, Json(upload)))
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(identifier): Params<String>,
) -> laravel::Result<Json<UploadStatus>> {
    Ok(Json(chunk_uploads::status(&user, &identifier).await?))
}

pub async fn update_chunk(
    Authenticated(user): Authenticated<User>,
    Params((identifier, index)): Params<(String, u64)>,
    Valid(input): Valid<ChunkUpload>,
) -> laravel::Result<StatusCode> {
    chunk_uploads::put_chunk(&user, &identifier, index, input.file).await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn complete(
    Authenticated(user): Authenticated<User>,
    Params(identifier): Params<String>,
) -> laravel::Result<Json<FileResource>> {
    let file = chunk_uploads::complete(&user, &identifier).await?;

    Ok(Json(FileResource::from(file)))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(identifier): Params<String>,
) -> laravel::Result<StatusCode> {
    chunk_uploads::cancel(&user, &identifier).await?;

    Ok(StatusCode::NO_CONTENT)
}
