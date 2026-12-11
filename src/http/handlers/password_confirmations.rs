use laravel::hash::{self, Password};
use laravel::http::NoContent;
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use crate::models::User;

const CONFIRMATION: &str = "rustbucket.auth.confirmation";

#[derive(Deserialize, Serialize)]
struct Confirmation {
    user_id: u64,
    expires_at: Timestamp,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ConfirmationInput {
    #[validate(required)]
    password: Password,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    session: Session,
    Valid(input): Valid<ConfirmationInput>,
) -> laravel::Result<NoContent> {
    if !hash::check(&input.password, &user.password).await {
        laravel::validation::invalid!(password => "The password is incorrect.");
    }

    session.regenerate()?;
    record(&session, &user);

    Ok(NoContent)
}

pub fn record(session: &Session, user: &User) {
    session.put(
        CONFIRMATION,
        Confirmation {
            user_id: user.id,
            expires_at: Timestamp::from(laravel::now() + 15.minutes()),
        },
    );
}

pub fn require(session: &Session, user: &User) -> laravel::Result<()> {
    if session.get::<Confirmation>(CONFIRMATION).is_some_and(|confirmation| {
        confirmation.user_id == user.id && confirmation.expires_at > Timestamp::from(laravel::now())
    }) {
        return Ok(());
    }

    Err(laravel::abort_with(
        423,
        "Confirm your password before changing credentials.",
    ))
}
