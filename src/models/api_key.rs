use laravel::model::model;
use laravel::time::Timestamp;

#[model]
pub struct ApiKey {
    pub id: u64,
    pub user_id: u64,
    pub name: String,
    #[serde(skip)]
    pub token_hash: String,
    pub expires_at: Timestamp,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl ApiKey {
    pub const TOKEN_PREFIX: &str = "rbk_";
    pub const SECRET_LENGTH: usize = 48;

    pub fn hash_token(token: &str) -> String {
        use sha2::{Digest, Sha256};

        hex::encode(Sha256::digest(token))
    }
}
