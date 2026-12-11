use laravel::model::model;
use laravel::time::Timestamp;
use serde_json::Value;

#[model]
pub struct PasskeyChallenge {
    pub id: u64,
    pub user_id: Option<u64>,
    #[serde(skip)]
    pub session_hash: String,
    pub purpose: String,
    #[serde(skip)]
    pub state: Value,
    pub expires_at: Timestamp,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
