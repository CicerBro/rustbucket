use laravel::http::{Created, NoContent};
use laravel::model::{create, update};
use laravel::pagination::Paginator;
use laravel::prelude::*;
use laravel::time::Timestamp;
use laravel::validation::Sometimes;
use serde::Serialize;
use url::Url;

use crate::models::{ShortLink, ShortLinkPolicy, User};
use crate::support::public_url;

#[laravel::input]
#[validate(authenticated)]
pub struct StoreShortLink {
    #[validate(required, max_length(2048), url)]
    destination: String,
    #[validate(regex(r"\A[A-Za-z0-9][A-Za-z0-9_-]{2,63}\z"))]
    identifier: Option<String>,
    expires_at: Option<Timestamp>,
}

#[laravel::input(fills = ShortLink)]
#[validate(authenticated)]
pub struct UpdateShortLink {
    #[validate(required, max_length(2048), url)]
    destination: Sometimes<String>,
    expires_at: Sometimes<Option<Timestamp>>,
}

#[derive(Serialize)]
pub struct ShortLinkResponse {
    #[serde(flatten)]
    link: ShortLink,
    url: String,
}

impl From<ShortLink> for ShortLinkResponse {
    fn from(link: ShortLink) -> Self {
        let url = public_url::to(&format!("/l/{}", link.identifier));

        Self { link, url }
    }
}

pub async fn index(Authenticated(user): Authenticated<User>) -> laravel::Result<Json<Paginator<ShortLinkResponse>>> {
    let links = ShortLink::query()
        .filter(ShortLink::user_id.eq(user.id))
        .order_by(ShortLink::id.desc())
        .paginate(25)
        .await?;

    Ok(Json(links.map(ShortLinkResponse::from)))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<StoreShortLink>,
) -> laravel::Result<Created<ShortLinkResponse>> {
    let identifier = input.identifier.unwrap_or_else(|| laravel::str::random(12));
    let destination = normalize_destination(&input.destination)?;

    let link = create!(ShortLink {
        user_id: user.id,
        identifier,
        destination,
        expires_at: input.expires_at,
    })
    .await
    .map_err(|error| {
        if laravel::db::is_unique_violation(&error) {
            laravel::abort_with(409, "This short-link identifier is already in use.")
        } else {
            error
        }
    })?;

    Ok(Created(link.into()))
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
) -> laravel::Result<Json<ShortLinkResponse>> {
    Ok(Json(owned_link(&user, id).await?.into()))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
    Valid(mut input): Valid<UpdateShortLink>,
) -> laravel::Result<Json<ShortLinkResponse>> {
    let mut link = owned_link(&user, id).await?;

    if let Sometimes::Present(destination) = &mut input.destination {
        *destination = normalize_destination(destination)?;
    }

    update!(link { ..input }).await?;

    Ok(Json(link.into()))
}

pub async fn destroy(Authenticated(user): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<NoContent> {
    owned_link(&user, id).await?.delete().await?;

    Ok(NoContent)
}

pub async fn redirect(Params(identifier): Params<String>) -> laravel::Result<Redirect> {
    let now = laravel::now().timestamp();
    let link = ShortLink::query()
        .filter(ShortLink::identifier.eq(identifier))
        .filter(User::active_owner(ShortLink::user_id))
        .first()
        .await?
        .filter(|link| link.expires_at.is_none_or(|expires_at| expires_at > now))
        .ok_or_else(|| laravel::abort(404).with_header("cache-control", "no-store"))?;

    Ok(Redirect::to(link.destination).with_header("cache-control", "no-store"))
}

async fn owned_link(user: &User, id: u64) -> laravel::Result<ShortLink> {
    let link = ShortLink::find(id).await?.or_abort(404)?;
    user.authorize(ShortLinkPolicy::manage, &link).await?;

    Ok(link)
}

fn normalize_destination(destination: &str) -> laravel::Result<String> {
    Url::parse(destination)
        .map(String::from)
        .map_err(|_| laravel::abort_with(422, "The destination must be an absolute HTTP or HTTPS URL."))
}
