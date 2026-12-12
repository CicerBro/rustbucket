use laravel::http::{IntoResponse, NoContent};
use laravel::model::update;
use laravel::pagination::Paginator;
use laravel::prelude::*;
use serde::Serialize;

use crate::models::{Folder, StoredFile, User};
use crate::support::public_url;

#[derive(Serialize)]
pub struct ShareLink {
    token: String,
    url: String,
}

#[derive(Serialize)]
struct SharedFolder {
    name: String,
    files: Paginator<SharedFile>,
}

#[derive(Serialize)]
struct SharedFile {
    name: String,
    size: u64,
    mime_type: String,
    url: String,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
) -> laravel::Result<Json<ShareLink>> {
    let mut folder = Folder::owned_or_fail(&user, id).await?;
    if folder.share_token.is_none() {
        update!(Folder::query().filter(Folder::id.eq(id) & Folder::share_token.is_null()) {
            share_token: laravel::str::random(40),
        })
        .await?;
        folder = Folder::owned_or_fail(&user, id).await?;
    }
    let token = folder.share_token.or_abort(409)?;
    let url = public_url::to(&format!("/a/{token}"));

    Ok(Json(ShareLink { token, url }))
}

pub async fn destroy(Authenticated(user): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<NoContent> {
    let mut folder = Folder::owned_or_fail(&user, id).await?;
    update!(folder {
        share_token: None::<String>
    })
    .await?;

    Ok(NoContent)
}

pub async fn show(Params(token): Params<String>) -> laravel::Result<Response> {
    let folder = Folder::query()
        .filter(Folder::share_token.eq(token))
        .filter(User::active_owner(Folder::user_id))
        .first_or_fail()
        .await?;
    let files = folder
        .files()
        .query()
        .filter(
            StoredFile::user_id.eq(folder.user_id) & StoredFile::is_public.eq(true) & StoredFile::is_deleting.eq(false),
        )
        .order_by(StoredFile::id.desc())
        .paginate(50)
        .await?
        .map(|file| SharedFile {
            url: file.public_url(),
            name: file.name,
            size: file.size,
            mime_type: file.mime_type,
        });

    Ok(Json(SharedFolder {
        name: folder.name,
        files,
    })
    .with_headers([
        ("Cache-Control", "private, no-store"),
        ("Referrer-Policy", "no-referrer"),
    ]))
}
