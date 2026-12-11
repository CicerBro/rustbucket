use laravel::auth::Auth;
use laravel::hash::Password;
use laravel::http::{IntoResponse, NoContent};
use laravel::prelude::*;

use super::password_confirmations;
use crate::models::User;

#[laravel::input]
#[validate(anyone)]
pub struct Credentials {
    #[transform(lowercase)]
    #[validate(required, email, max_length(254))]
    email: String,
    #[validate(required)]
    password: Password,
}

pub async fn store(auth: Auth<User>, session: Session, Valid(input): Valid<Credentials>) -> laravel::Result<Response> {
    let user = auth.attempt(&input.email, &input.password).await?;
    password_confirmations::record(&session, &user);

    Ok(Json(user).with_header("cache-control", "no-store"))
}

pub async fn show(Authenticated(user): Authenticated<User>) -> Response {
    Json(user).with_header("cache-control", "no-store")
}

pub async fn destroy(auth: Auth<User>) -> laravel::Result<NoContent> {
    auth.logout().await?;
    Ok(NoContent)
}
