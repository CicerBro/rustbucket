use laravel::db;
use laravel::hash::Password;
use laravel::model::{create, update};
use laravel::pagination::Paginator;
use laravel::prelude::*;
use laravel::validation::{Sometimes, invalid};

use crate::models::User;

#[laravel::query]
pub struct UserFilters {
    #[validate(max_length(255))]
    search: Option<String>,
    #[default = 25]
    #[validate(min_value(1), max_value(100))]
    per_page: u32,
}

#[laravel::input(fills = User)]
#[validate(authenticated)]
pub struct NewUser {
    #[validate(required, max_length(255))]
    name: String,
    #[transform(lowercase)]
    #[validate(bail, required, max_length(254), email, unique(User::email))]
    email: String,
    #[validate(required, password(min = 12))]
    password: Password,
    #[validate(min_value(0))]
    quota_bytes: Option<i64>,
}

#[laravel::input(fills = User)]
#[validate(authenticated)]
pub struct UpdateUser {
    #[validate(required, max_length(255))]
    name: Sometimes<String>,
    #[validate(min_value(0))]
    quota_bytes: Sometimes<Option<i64>>,
}

pub async fn index(Query(filters): Query<UserFilters>) -> laravel::Result<Json<Paginator<User>>> {
    let mut users = User::query();
    if let Some(search) = filters.search {
        users = users.filter(User::name.contains(&search) | User::email.contains(&search));
    }

    let users = users
        .order_by(User::id)
        .paginate(filters.per_page.into())
        .await?
        .with_query_string();

    Ok(Json(users))
}

pub async fn store(Valid(input): Valid<NewUser>) -> laravel::Result<(StatusCode, Json<User>)> {
    match create!(User { ..input }).await {
        Ok(user) => Ok((StatusCode::CREATED, Json(user))),
        Err(error) if db::is_unique_violation(&error) => {
            invalid!(email => "That email address already belongs to an account.");
        }
        Err(error) => Err(error),
    }
}

pub async fn show(Params(id): Params<u64>) -> laravel::Result<Json<User>> {
    Ok(Json(User::find_or_fail(id).await?))
}

pub async fn update(Params(id): Params<u64>, Valid(input): Valid<UpdateUser>) -> laravel::Result<Json<User>> {
    let mut user = User::find_or_fail(id).await?;
    update!(user { ..input }).await?;

    Ok(Json(user))
}
