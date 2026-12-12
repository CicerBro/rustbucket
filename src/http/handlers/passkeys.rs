use laravel::db;
use laravel::http::{Created, IntoResponse, NoContent};
use laravel::model::create;
use laravel::prelude::*;
use laravel::time::Timestamp;
use laravel::validation::InvalidInput;
use serde::Serialize;
use serde_json::Value;
use webauthn_rs::prelude::{Passkey as WebauthnPasskey, PasskeyRegistration, RegisterPublicKeyCredential, Uuid};

use super::password_confirmations;
use crate::config::passkeys::relying_party;
use crate::models::{Passkey, User};
use crate::support::passkeys::{Ceremony, digest};

#[laravel::input]
#[validate(authenticated)]
pub struct Registration {
    #[validate(required, max_length(100))]
    name: String,
    #[validate(required)]
    credential: Value,
}

#[derive(db::FromRow, Serialize)]
struct PasskeyMetadata {
    id: u64,
    user_id: u64,
    name: String,
    last_used_at: Option<Timestamp>,
    created_at: Timestamp,
    updated_at: Timestamp,
}

pub async fn index(Authenticated(user): Authenticated<User>) -> laravel::Result<Response> {
    let passkeys = db::table("passkeys")
        .select((
            Passkey::id,
            Passkey::user_id,
            Passkey::name,
            Passkey::last_used_at,
            Passkey::created_at,
            Passkey::updated_at,
        ))
        .filter(Passkey::user_id.eq(user.id))
        .order_by(Passkey::id.desc())
        .get::<PasskeyMetadata>()
        .await?;

    Ok(Json(passkeys).with_header("cache-control", "no-store"))
}

pub async fn create(Authenticated(user): Authenticated<User>, session: Session) -> laravel::Result<Response> {
    password_confirmations::require(&session, &user)?;
    let party = relying_party()?;
    let handle = user_handle(&user).await?;
    let exclusions = db::table("passkeys")
        .filter(Passkey::user_id.eq(user.id))
        .pluck::<Value>(Passkey::credential)
        .await?;
    let credentials = exclusions
        .into_iter()
        .map(|credential| serde_json::from_value::<WebauthnPasskey>(credential).map(|key| key.cred_id().clone()))
        .collect::<Result<Vec<_>, _>>()?;
    let (options, state) = party
        .start_passkey_registration(handle, &user.email, &user.name, Some(credentials))
        .map_err(|error| laravel::Error::new(500, error))?;
    let mut options = serde_json::to_value(options)?;
    options["publicKey"]["authenticatorSelection"]["residentKey"] = "required".into();
    options["publicKey"]["authenticatorSelection"]["requireResidentKey"] = true.into();
    Ceremony::Registration.begin(&session, Some(user.id), state).await?;

    Ok(Json(options).with_header("cache-control", "no-store"))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Registration>,
) -> laravel::Result<Response> {
    password_confirmations::require(&session, &user)?;
    let party = relying_party()?;
    let state: PasskeyRegistration = Ceremony::Registration.take(&session, Some(user.id)).await?;
    let credential =
        serde_json::from_value::<RegisterPublicKeyCredential>(input.credential).map_err(registration_error)?;
    let passkey = party
        .finish_passkey_registration(&credential, &state)
        .map_err(registration_error)?;
    let result = create!(Passkey {
        user_id: user.id,
        name: input.name,
        credential_id_hash: digest(passkey.cred_id().as_ref()),
        credential: serde_json::to_value(passkey)?,
    })
    .await;
    match result {
        Ok(passkey) => Ok(Created(passkey).with_header("cache-control", "no-store")),
        Err(error) if db::is_unique_violation(&error) => {
            laravel::validation::invalid!(credential => "This passkey is already registered.");
        }
        Err(error) => Err(error),
    }
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    session: Session,
    Params(id): Params<u64>,
) -> laravel::Result<NoContent> {
    password_confirmations::require(&session, &user)?;
    let deleted = Passkey::query()
        .filter(Passkey::id.eq(id) & Passkey::user_id.eq(user.id))
        .delete()
        .await?;
    if deleted != 1 {
        return Err(laravel::abort(404));
    }
    Ok(NoContent)
}

async fn user_handle(user: &User) -> laravel::Result<Uuid> {
    if let Some(handle) = &user.passkey_user_handle {
        return Uuid::parse_str(handle).map_err(|error| laravel::Error::new(500, error));
    }

    let handle = Uuid::new_v4();
    let updated = User::query()
        .filter(User::id.eq(user.id) & User::passkey_user_handle.is_null())
        .update()
        .passkey_user_handle(handle.to_string())
        .await?;
    if updated == 1 {
        return Ok(handle);
    }

    let stored = User::query().find(user.id).await?.or_abort(404)?;
    let handle = stored.passkey_user_handle.or_abort(409)?;
    Uuid::parse_str(&handle).map_err(|error| laravel::Error::new(500, error))
}

fn registration_error(error: impl std::fmt::Display) -> laravel::Error {
    tracing::debug!(%error, "Passkey registration rejected");
    InvalidInput::new()
        .with("credential", "The passkey registration could not be verified.")
        .into()
}
