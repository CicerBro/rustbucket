use laravel::http::{Created, NoContent};
use laravel::model::{create, update};
use laravel::pagination::Paginator;
use laravel::prelude::*;

use crate::models::{Folder, User};

#[laravel::query]
pub struct FolderFilters {
    #[validate(max_length(255))]
    q: Option<String>,
}

#[laravel::input(fills = Folder)]
#[validate(authenticated)]
pub struct FolderName {
    #[validate(required, max_length(120))]
    pub name: String,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Query(filters): Query<FolderFilters>,
) -> laravel::Result<Json<Paginator<Folder>>> {
    let mut query = Folder::query().filter(Folder::user_id.eq(user.id));
    if let Some(name) = filters.q {
        query = query.filter(Folder::name.contains(name));
    }
    let folders = query.order_by(Folder::name).order_by(Folder::id).paginate(50).await?;

    Ok(Json(folders.with_query_string()))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<FolderName>,
) -> laravel::Result<Created<Folder>> {
    let folder = create!(Folder {
        user_id: user.id,
        ..input
    })
    .await?;

    Ok(Created(folder))
}

pub async fn show(Authenticated(user): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<Json<Folder>> {
    Ok(Json(Folder::owned_or_fail(&user, id).await?))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
    Valid(input): Valid<FolderName>,
) -> laravel::Result<Json<Folder>> {
    let mut folder = Folder::owned_or_fail(&user, id).await?;
    update!(folder { ..input }).await?;

    Ok(Json(folder))
}

pub async fn destroy(Authenticated(user): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<NoContent> {
    Folder::owned_or_fail(&user, id).await?.delete().await?;

    Ok(NoContent)
}
