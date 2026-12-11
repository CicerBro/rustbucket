use laravel::crypt::Encrypted;
use laravel::db::Json;
use laravel::model::model;
use laravel::time::Timestamp;

#[model]
pub(crate) struct TwoFactorCredential {
    pub id: u64,
    pub user_id: u64,
    #[serde(skip)]
    pub secret: Encrypted<String>,
    #[serde(skip)]
    pub recovery_hashes: Json<Vec<String>>,
    pub expires_at: Option<Timestamp>,
    pub confirmed_at: Option<Timestamp>,
    #[serde(skip)]
    pub last_used_step: Option<u64>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
