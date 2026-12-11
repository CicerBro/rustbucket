use laravel::auth::Auth;
use laravel::db;
use laravel::hash::Password;
use laravel::http::IntoResponse;
use laravel::inertia::{self, Page, props};
use laravel::model::create;
use laravel::prelude::*;
use laravel::validation::{ValidRequest, ValidatesRequest, invalid};

use super::{dashboard, sessions};
use crate::models::{InstanceSettings, User};

#[laravel::input(fills = User)]
pub struct Registration {
    #[validate(required, max_length(255))]
    name: String,
    #[transform(lowercase)]
    #[validate(bail, required, max_length(254), email, unique(User::email))]
    email: String,
    #[validate(required, password(min = 12))]
    password: Password,
}

impl ValidatesRequest for Registration {
    async fn authorize(_: &Request) -> laravel::Result<bool> {
        ensure_open().await?;
        Ok(true)
    }
}

pub async fn create() -> laravel::Result<Page> {
    ensure_open().await?;
    Ok(inertia::render("Auth/Register", props! {}))
}

pub async fn store(auth: Auth<User>, session: Session, input: ValidRequest<Registration>) -> laravel::Result<Response> {
    let (input, request) = input.into_parts();
    let user = match create!(User { ..input }).await {
        Ok(user) => user,
        Err(error) if db::is_unique_violation(&error) => {
            invalid!(email => "That email address already belongs to an account.");
        }
        Err(error) => return Err(error),
    };

    auth.login(&user).await?;
    sessions::record_sign_in(&session, &user).await;

    if request.header("X-Inertia") == Some("true") {
        return Ok(Response::new(redirect!(dashboard::show)).with_header("cache-control", "no-store"));
    }

    Ok((StatusCode::CREATED, Json(user)).with_header("cache-control", "no-store"))
}

async fn ensure_open() -> laravel::Result<()> {
    if !InstanceSettings::load().await?.registration_available().await? {
        return Err(laravel::abort_with(404, "Registration is closed."));
    }

    Ok(())
}
