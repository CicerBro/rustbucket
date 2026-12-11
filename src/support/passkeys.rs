use laravel::model::create;
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde::Serialize;
use serde::de::DeserializeOwned;
use sha2::{Digest, Sha256};

use crate::models::PasskeyChallenge;

const SESSION_KEY: &str = "rustbucket.auth.passkey_challenge";

#[derive(Clone, Copy)]
pub enum Ceremony {
    Login,
    Registration,
}

impl Ceremony {
    pub async fn begin(self, session: &Session, user_id: Option<u64>, state: impl Serialize) -> laravel::Result<()> {
        let session_hash = digest(session.id().as_bytes());
        let now = laravel::now();
        PasskeyChallenge::query()
            .filter(
                PasskeyChallenge::expires_at.le(Timestamp::from(now.clone()))
                    | PasskeyChallenge::session_hash.eq(&session_hash),
            )
            .delete()
            .await?;

        let challenge = create!(PasskeyChallenge {
            user_id,
            session_hash,
            purpose: self.purpose(),
            state: serde_json::to_value(state)?,
            expires_at: Timestamp::from(now + 5.minutes()),
        })
        .await?;
        session.put(SESSION_KEY, challenge.id);

        Ok(())
    }

    pub async fn take<T: DeserializeOwned>(self, session: &Session, user_id: Option<u64>) -> laravel::Result<T> {
        let id = session.pull::<u64>(SESSION_KEY).ok_or_else(expired_challenge)?;
        let session_hash = digest(session.id().as_bytes());
        let condition = PasskeyChallenge::id.eq(id)
            & PasskeyChallenge::session_hash.eq(session_hash)
            & PasskeyChallenge::purpose.eq(self.purpose())
            & PasskeyChallenge::user_id.eq(user_id)
            & PasskeyChallenge::expires_at.gt(Timestamp::from(laravel::now()));
        let pending = || PasskeyChallenge::query().filter(condition.clone());
        let challenge = pending().first().await?.ok_or_else(expired_challenge)?;

        // Deleting conditionally also consumes the challenge when requests share a session concurrently.
        if pending().delete().await? != 1 {
            return Err(expired_challenge());
        }

        Ok(serde_json::from_value(challenge.state)?)
    }

    fn purpose(self) -> &'static str {
        match self {
            Self::Login => "login",
            Self::Registration => "registration",
        }
    }
}

pub fn digest(value: &[u8]) -> String {
    hex::encode(Sha256::digest(value))
}

fn expired_challenge() -> laravel::Error {
    laravel::abort_with(422, "Start a new passkey challenge and try again.")
}
