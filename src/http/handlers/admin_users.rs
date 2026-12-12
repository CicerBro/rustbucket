use laravel::db;
use laravel::hash::Password;
use laravel::http::{IntoResponse, NoContent};
use laravel::inertia::{self, props};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::time::Timestamp;
use laravel::validation::{Sometimes, invalid};
use serde::Serialize;

use crate::actions::account_deletion::{self, Deletion};
use crate::models::User;

#[derive(db::FromRow, Serialize)]
pub struct AdminUser {
    id: u64,
    name: String,
    email: String,
    email_verified_at: Option<Timestamp>,
    is_admin: bool,
    is_deleting: bool,
    quota_bytes: Option<i64>,
    created_at: Timestamp,
    updated_at: Timestamp,
}

impl From<User> for AdminUser {
    fn from(user: User) -> Self {
        Self {
            id: user.id,
            name: user.name,
            email: user.email,
            email_verified_at: user.email_verified_at,
            is_admin: user.is_admin,
            is_deleting: user.is_deleting,
            quota_bytes: user.quota_bytes,
            created_at: user.created_at,
            updated_at: user.updated_at,
        }
    }
}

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
#[derive(Clone)]
pub struct UpdateUser {
    #[validate(required, max_length(255))]
    name: Sometimes<String>,
    #[validate(min_value(0))]
    quota_bytes: Sometimes<Option<i64>>,
}

pub async fn index(Query(filters): Query<UserFilters>, request: Request) -> laravel::Result<Response> {
    if request.header("X-Inertia") == Some("true")
        || request.prefers(&["application/json", "text/html"]) == Some("text/html")
    {
        return Ok(inertia::render("Admin/Users", props! {})
            .with_header("cache-control", "private, no-store")
            .into_response());
    }

    let mut users = db::table("users").select((
        User::id,
        User::name,
        User::email,
        User::email_verified_at,
        User::is_admin,
        User::is_deleting,
        User::quota_bytes,
        User::created_at,
        User::updated_at,
    ));
    if let Some(search) = filters.search {
        users = users.filter(User::name.contains(&search) | User::email.contains(&search));
    }

    let users = users
        .order_by(User::id)
        .paginate::<AdminUser>(filters.per_page.into())
        .await?
        .with_query_string();

    Ok(Json(users).with_header("cache-control", "private, no-store"))
}

pub async fn store(Valid(input): Valid<NewUser>) -> laravel::Result<(StatusCode, Json<AdminUser>)> {
    match create!(User { ..input }).await {
        Ok(user) => Ok((StatusCode::CREATED, Json(user.into()))),
        Err(error) if db::is_unique_violation(&error) => {
            invalid!(email => "That email address already belongs to an account.");
        }
        Err(error) => Err(error),
    }
}

pub async fn show(Params(id): Params<u64>) -> laravel::Result<Json<AdminUser>> {
    Ok(Json(User::find_or_fail(id).await?.into()))
}

pub async fn update(Params(id): Params<u64>, Valid(input): Valid<UpdateUser>) -> laravel::Result<Json<AdminUser>> {
    let user = db::transaction_with_attempts(5, async |_| {
        let mut user = User::query()
            .filter(User::id.eq(id))
            .lock_for_update()
            .first_or_fail()
            .await?;
        if user.is_deleting {
            return Err(laravel::abort_with(409, "This account is being deleted."));
        }
        update!(user { ..input }).await?;
        Ok(user)
    })
    .await?;

    Ok(Json(user.into()))
}

pub async fn destroy(Params(id): Params<u64>) -> laravel::Result<Response> {
    Ok(match account_deletion::destroy(id).await? {
        Deletion::Complete => NoContent.into_response(),
        Deletion::Pending => (StatusCode::ACCEPTED, Json(serde_json::json!({ "is_deleting": true }))).into_response(),
    })
}
