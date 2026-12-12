use laravel::auth::Auth;
use laravel::http::IntoResponse;
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde_json::Value;
use webauthn_rs::prelude::{DiscoverableAuthentication, Passkey as WebauthnPasskey, PublicKeyCredential};

use super::sessions;
use crate::config::passkeys::relying_party;
use crate::models::{Passkey, User};
use crate::support::passkeys::{Ceremony, digest};

#[laravel::input]
#[validate(anyone)]
pub struct Assertion {
    #[validate(required)]
    credential: Value,
}

pub async fn create(session: Session) -> laravel::Result<Response> {
    let (options, state) = relying_party()?
        .start_discoverable_authentication()
        .map_err(|error| laravel::Error::new(500, error))?;
    Ceremony::Login.begin(&session, None, state).await?;

    Ok(Json(options).with_header("cache-control", "no-store"))
}

pub async fn store(auth: Auth<User>, session: Session, Valid(input): Valid<Assertion>) -> laravel::Result<Response> {
    let party = relying_party()?;
    let state: DiscoverableAuthentication = Ceremony::Login.take(&session, None).await?;
    let credential =
        serde_json::from_value::<PublicKeyCredential>(input.credential).map_err(|_| invalid_assertion())?;
    let (handle, id) = party
        .identify_discoverable_authentication(&credential)
        .map_err(|_| invalid_assertion())?;
    let user = User::query()
        .filter(User::passkey_user_handle.eq(handle.to_string()) & User::can_access())
        .first()
        .await?
        .ok_or_else(invalid_assertion)?;
    let registered = Passkey::query()
        .filter(Passkey::user_id.eq(user.id) & Passkey::credential_id_hash.eq(digest(id)))
        .first()
        .await?
        .ok_or_else(invalid_assertion)?;
    let mut key: WebauthnPasskey = serde_json::from_value(registered.credential)?;

    let result = party
        .finish_discoverable_authentication_v2(&credential, state, &key)
        .map_err(|_| invalid_assertion())?;
    key.update_credential(&result).ok_or_else(invalid_assertion)?;

    let now = Timestamp::from(laravel::now());
    let updated = Passkey::query()
        .filter(Passkey::id.eq(registered.id) & Passkey::revision.eq(registered.revision))
        .update()
        .credential(serde_json::to_value(key)?)
        .revision(registered.revision + 1)
        .last_used_at(now)
        .await?;
    if updated != 1 {
        return Err(invalid_assertion());
    }

    auth.login(&user).await?;
    sessions::record_sign_in(&session, &user).await;
    Ok(Json(user).with_header("cache-control", "no-store"))
}

fn invalid_assertion() -> laravel::Error {
    laravel::abort_with(422, "The passkey assertion could not be verified.")
}
