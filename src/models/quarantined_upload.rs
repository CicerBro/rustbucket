use laravel::model::model;
use laravel::time::Timestamp;

#[model]
pub struct QuarantinedUpload {
    pub id: u64,
    #[serde(skip)]
    pub user_id: Option<u64>,
    #[serde(skip)]
    pub storage_key: String,
    pub name: String,
    pub mime_type: String,
    pub size: u64,
    #[default]
    pub is_rejecting: bool,
    #[serde(skip)]
    pub deletion_started_at: Option<Timestamp>,
    #[serde(skip)]
    pub deletion_retry_at: Option<Timestamp>,
    #[default]
    #[serde(skip)]
    pub deletion_attempts: u32,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl QuarantinedUpload {
    pub(crate) fn storage_path(&self) -> String {
        format!("files/{}", self.storage_key)
    }
}
