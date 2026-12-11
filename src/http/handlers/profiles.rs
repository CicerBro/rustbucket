use laravel::db;
use laravel::http::IntoResponse;
use laravel::model::update;
use laravel::prelude::*;
use laravel::time::Timestamp;
use laravel::validation::{Sometimes, invalid};

use super::password_confirmations;
use crate::models::User;

#[laravel::input(fills = User)]
#[validate(authenticated)]
pub struct UpdateProfile {
    #[validate(required, max_length(255))]
    name: Sometimes<String>,
    #[transform(lowercase)]
    #[validate(bail, required, max_length(254), email, unique(User::email, ignore = user))]
    email: Sometimes<String>,
}

pub async fn update(
    Authenticated(mut user): Authenticated<User>,
    session: Session,
    Valid(mut input): Valid<UpdateProfile>,
) -> laravel::Result<Response> {
    let updated = if input.email.present().is_some_and(|email| email != &user.email) {
        password_confirmations::require(&session, &user)?;
        update!(user {
            email_verified_at: None::<Timestamp>,
            ..input
        })
        .await
    } else {
        input.email = Sometimes::Missing;
        update!(user { ..input }).await
    };

    match updated {
        Ok(_) => Ok(Json(user).with_header("cache-control", "no-store")),
        Err(error) if db::is_unique_violation(&error) => {
            invalid!(email => "That email address already belongs to an account.");
        }
        Err(error) => Err(error),
    }
}
