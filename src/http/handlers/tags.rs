use laravel::db;
use laravel::http::{Created, NoContent};
use laravel::model::{create, update};
use laravel::pagination::Paginator;
use laravel::prelude::*;
use laravel::validation::invalid;

use crate::models::{Tag, User};

#[laravel::query]
pub struct TagFilters {
    #[validate(max_length(255))]
    q: Option<String>,
}

#[laravel::input(fills = Tag)]
#[validate(authenticated)]
pub struct TagName {
    #[validate(required, max_length(80))]
    pub name: String,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Query(filters): Query<TagFilters>,
) -> laravel::Result<Json<Paginator<Tag>>> {
    let mut query = Tag::query().filter(Tag::user_id.eq(user.id));
    if let Some(name) = filters.q {
        query = query.filter(Tag::name.contains(name));
    }
    let tags = query.order_by(Tag::name).order_by(Tag::id).paginate(50).await?;

    Ok(Json(tags.with_query_string()))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<TagName>,
) -> laravel::Result<Created<Tag>> {
    let tag = create!(Tag {
        user_id: user.id,
        ..input
    })
    .await;
    if tag.as_ref().is_err_and(db::is_unique_violation) {
        invalid!(name => "You already have a tag with this name.");
    }

    Ok(Created(tag?))
}

pub async fn show(Authenticated(user): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<Json<Tag>> {
    Ok(Json(Tag::owned_or_fail(&user, id).await?))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
    Valid(input): Valid<TagName>,
) -> laravel::Result<Json<Tag>> {
    let mut tag = Tag::owned_or_fail(&user, id).await?;
    let updated = update!(tag { ..input }).await;
    if updated.as_ref().is_err_and(db::is_unique_violation) {
        invalid!(name => "You already have a tag with this name.");
    }
    updated?;

    Ok(Json(tag))
}

pub async fn destroy(Authenticated(user): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<NoContent> {
    Tag::owned_or_fail(&user, id).await?.delete().await?;

    Ok(NoContent)
}
