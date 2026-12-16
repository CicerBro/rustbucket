use laravel::auth::Auth;
use laravel::http::IntoResponse;
use laravel::inertia::{self, props};
use laravel::prelude::*;
use laravel::time::Timestamp;
use laravel::validation::{ValidRequest, invalid};
use serde::{Deserialize, Serialize};

use super::sessions;
use crate::actions::two_factor;
use crate::models::User;

pub(super) const PATH: &str = "/two-factor-challenge";
const PENDING: &str = "rustbucket.auth.two_factor";

#[derive(Deserialize, Serialize)]
struct PendingChallenge {
    user_id: u64,
    credential_id: u64,
    #[serde(default)]
    remember: bool,
    expires_at: Timestamp,
}

#[laravel::input]
#[validate(anyone)]
pub struct Code {
    #[validate(required, max_length(128))]
    code: String,
}

pub(super) fn begin(session: &Session, user_id: u64, credential_id: u64, remember: bool) -> laravel::Result<()> {
    session.regenerate()?;
    session.put(
        PENDING,
        PendingChallenge {
            user_id,
            credential_id,
            remember,
            expires_at: Timestamp::from(laravel::now() + 5.minutes()),
        },
    );
    Ok(())
}

pub(super) fn clear(session: &Session) {
    session.forget(PENDING);
}

pub async fn create(session: Session) -> Response {
    if pending(&session).is_none() {
        return Response::new(Redirect::to("/login")).with_header("cache-control", "no-store");
    }

    inertia::render("Auth/TwoFactorChallenge", props! {})
        .with_header("cache-control", "no-store")
        .into_response()
}

pub async fn store(auth: Auth<User>, session: Session, input: ValidRequest<Code>) -> laravel::Result<Response> {
    let inertia = input.request().header("X-Inertia") == Some("true");
    let Some(challenge) = pending(&session) else {
        return expired(inertia);
    };
    let Some(user) = User::find_active(challenge.user_id).await? else {
        clear(&session);
        return expired(inertia);
    };
    if two_factor::active_id(user.id).await? != Some(challenge.credential_id) {
        clear(&session);
        return expired(inertia);
    }
    if !two_factor::verify(user.id, challenge.credential_id, &input.code).await? {
        invalid!(code => "This code is invalid or has already been used.");
    }

    sessions::finish(&auth, &session, user, challenge.remember, inertia).await
}

fn pending(session: &Session) -> Option<PendingChallenge> {
    let challenge = session.get::<PendingChallenge>(PENDING)?;
    if challenge.expires_at <= Timestamp::from(laravel::now()) {
        clear(session);
        return None;
    }
    Some(challenge)
}

fn expired(inertia: bool) -> laravel::Result<Response> {
    if inertia {
        return Ok(Response::new(Redirect::to("/login")).with_header("cache-control", "no-store"));
    }
    Err(laravel::abort_with(
        422,
        "Your sign-in challenge expired. Sign in again.",
    ))
}
