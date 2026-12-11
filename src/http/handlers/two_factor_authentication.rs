use laravel::db;
use laravel::http::{IntoResponse, NoContent};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::rate_limit::{self, Limit};
use laravel::time::Timestamp;
use laravel::validation::invalid;
use serde::Serialize;
use sha2::{Digest, Sha256};
use totp_rs::{Builder, Secret};
use uuid::Uuid;

use super::password_confirmations;
use crate::models::{TwoFactorCredential, User};

const RECOVERY_CODE_COUNT: usize = 8;

#[laravel::input]
#[validate(authenticated)]
pub struct Code {
    #[validate(required, max_length(128))]
    code: String,
}

#[derive(Serialize)]
struct Status {
    enabled: bool,
    recovery_codes_remaining: usize,
}

#[derive(Serialize)]
struct Setup {
    secret: String,
    provisioning_url: String,
}

#[derive(Serialize)]
struct RecoveryCodes {
    recovery_codes: Vec<String>,
}

enum CodeMatch {
    Totp(u64),
    Recovery(usize),
}

pub async fn show(Authenticated(user): Authenticated<User>) -> laravel::Result<Response> {
    let active = TwoFactorCredential::query()
        .filter(TwoFactorCredential::user_id.eq(user.id) & TwoFactorCredential::confirmed_at.is_not_null())
        .first()
        .await?;

    Ok(Json(Status {
        enabled: active.is_some(),
        recovery_codes_remaining: active.map_or(0, |credential| credential.recovery_hashes.0.len()),
    })
    .with_header("cache-control", "no-store"))
}

pub async fn store(Authenticated(user): Authenticated<User>, session: Session) -> laravel::Result<Response> {
    password_confirmations::require(&session, &user)?;
    let secret = db::transaction_with_attempts(5, async |_| {
        let current = locked_credential(user.id).await?;
        let now = laravel::now();
        let expires_at = Some(Timestamp::from(now.clone() + 10.minutes()));
        if let Some(mut pending) = current {
            if pending.confirmed_at.is_some() {
                return Err(laravel::abort_with(
                    409,
                    "Two-factor authentication is already enabled.",
                ));
            }
            if pending
                .expires_at
                .is_some_and(|expires_at| expires_at > Timestamp::from(now))
            {
                return Ok(pending.secret.as_ref().to_owned());
            }

            let secret = Secret::generate().to_base32();
            update!(pending {
                secret: &secret,
                expires_at
            })
            .await?;
            return Ok(secret);
        }

        let secret = Secret::generate().to_base32();
        create!(TwoFactorCredential {
            user_id: user.id,
            secret: &secret,
            recovery_hashes: db::Json(Vec::new()),
            expires_at,
        })
        .await?;
        Ok(secret)
    })
    .await?;

    let provisioning_url = totp_builder(&secret)?
        .with_issuer(Some("Rustbucket"))
        .with_account_name(user.email.replace(':', "_"))
        .build()
        .and_then(|totp| totp.to_url())
        .map_err(totp_error)?;
    Ok(Json(Setup {
        secret,
        provisioning_url,
    })
    .with_header("cache-control", "no-store"))
}

pub async fn confirm(
    Authenticated(user): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Code>,
) -> laravel::Result<Response> {
    password_confirmations::require(&session, &user)?;
    limit_attempt(user.id).await?;
    let recovery_codes = db::transaction_with_attempts(5, async |_| {
        let pending = locked_credential(user.id).await?;
        let now = Timestamp::from(laravel::now());
        let Some(mut pending) = pending.filter(|credential| {
            credential.confirmed_at.is_none() && credential.expires_at.is_some_and(|expires_at| expires_at > now)
        }) else {
            invalid!(code => "Start a new two-factor setup and try again.");
        };
        let Some(step) = check_totp(pending.secret.as_ref(), &input.code)? else {
            invalid!(code => "Enter a valid code from your authenticator app.");
        };

        let (recovery_codes, recovery_hashes) = generate_recovery_codes();
        update!(pending {
            confirmed_at: Some(now),
            expires_at: None::<Timestamp>,
            last_used_step: Some(step),
            recovery_hashes: db::Json(recovery_hashes),
        })
        .await?;
        Ok(recovery_codes)
    })
    .await?;

    Ok(Json(RecoveryCodes { recovery_codes }).with_header("cache-control", "no-store"))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Code>,
) -> laravel::Result<NoContent> {
    password_confirmations::require(&session, &user)?;
    limit_attempt(user.id).await?;
    db::transaction_with_attempts(5, async |_| {
        let credential = locked_active_credential(user.id).await?;
        if check_code(&credential, &input.code)?.is_none() {
            invalid!(code => "The authentication code is invalid or has already been used.");
        }
        credential.delete().await?;
        Ok(())
    })
    .await?;

    Ok(NoContent)
}

pub async fn regenerate_recovery_codes(
    Authenticated(user): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Code>,
) -> laravel::Result<Response> {
    password_confirmations::require(&session, &user)?;
    limit_attempt(user.id).await?;
    let recovery_codes = db::transaction_with_attempts(5, async |_| {
        let mut credential = locked_active_credential(user.id).await?;
        let last_used_step = match check_code(&credential, &input.code)? {
            Some(CodeMatch::Totp(step)) => Some(step),
            Some(CodeMatch::Recovery(_)) => credential.last_used_step,
            None => invalid!(code => "The authentication code is invalid or has already been used."),
        };

        let (recovery_codes, recovery_hashes) = generate_recovery_codes();
        update!(credential {
            last_used_step,
            recovery_hashes: db::Json(recovery_hashes),
        })
        .await?;
        Ok(recovery_codes)
    })
    .await?;

    Ok(Json(RecoveryCodes { recovery_codes }).with_header("cache-control", "no-store"))
}

pub(crate) async fn active_id(user_id: u64) -> laravel::Result<Option<u64>> {
    TwoFactorCredential::query()
        .filter(TwoFactorCredential::user_id.eq(user_id) & TwoFactorCredential::confirmed_at.is_not_null())
        .value(TwoFactorCredential::id)
        .await
}

pub(crate) async fn verify(user_id: u64, credential_id: u64, code: &str) -> laravel::Result<bool> {
    limit_attempt(user_id).await?;
    db::transaction_with_attempts(5, async |_| {
        let Some(mut credential) = locked_credential(user_id)
            .await?
            .filter(|credential| credential.id == credential_id && credential.confirmed_at.is_some())
        else {
            return Ok(false);
        };
        match check_code(&credential, code)? {
            Some(CodeMatch::Totp(step)) => {
                update!(credential {
                    last_used_step: Some(step)
                })
                .await?;
            }
            Some(CodeMatch::Recovery(index)) => {
                let mut recovery_hashes = credential.recovery_hashes.0.clone();
                recovery_hashes.remove(index);
                update!(credential {
                    recovery_hashes: db::Json(recovery_hashes)
                })
                .await?;
            }
            None => return Ok(false),
        }

        Ok(true)
    })
    .await
}

async fn locked_credential(user_id: u64) -> laravel::Result<Option<TwoFactorCredential>> {
    TwoFactorCredential::query()
        .filter(TwoFactorCredential::user_id.eq(user_id))
        .lock_for_update()
        .first()
        .await
}

async fn locked_active_credential(user_id: u64) -> laravel::Result<TwoFactorCredential> {
    locked_credential(user_id)
        .await?
        .filter(|credential| credential.confirmed_at.is_some())
        .ok_or_else(|| laravel::abort_with(409, "Two-factor authentication is not enabled."))
}

async fn limit_attempt(user_id: u64) -> laravel::Result<()> {
    rate_limit::attempt(&format!("rustbucket:two-factor:{user_id}"), Limit::per_minute(5)).await??;
    Ok(())
}

fn check_code(credential: &TwoFactorCredential, code: &str) -> laravel::Result<Option<CodeMatch>> {
    if let Ok(recovery_code) = Uuid::parse_str(code) {
        let digest = recovery_digest(recovery_code);
        return Ok(credential
            .recovery_hashes
            .0
            .iter()
            .position(|hash| hash == &digest)
            .map(CodeMatch::Recovery));
    }

    Ok(check_totp(credential.secret.as_ref(), code)?
        .filter(|step| credential.last_used_step.is_none_or(|previous| *step > previous))
        .map(CodeMatch::Totp))
}

fn check_totp(secret: &str, code: &str) -> laravel::Result<Option<u64>> {
    let unix_time = Timestamp::from(laravel::now()).as_second().max(0) as u64;
    let totp = totp_builder(secret)?.build().map_err(totp_error)?;
    Ok(totp.check(code, unix_time))
}

fn totp_builder(secret: &str) -> laravel::Result<Builder> {
    let secret = Secret::try_from_base32(secret).map_err(totp_error)?;
    Ok(Builder::new().with_secret(secret))
}

fn totp_error(error: impl std::error::Error + Send + Sync + 'static) -> laravel::Error {
    laravel::Error::new(StatusCode::INTERNAL_SERVER_ERROR, error)
}

fn generate_recovery_codes() -> (Vec<String>, Vec<String>) {
    (0..RECOVERY_CODE_COUNT)
        .map(|_| {
            let code = Uuid::new_v4();
            (code.to_string(), recovery_digest(code))
        })
        .unzip()
}

fn recovery_digest(code: Uuid) -> String {
    hex::encode(Sha256::digest(code.as_bytes()))
}
