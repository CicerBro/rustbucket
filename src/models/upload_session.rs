use laravel::model::model;
use laravel::time::Timestamp;

#[model]
pub struct UploadSession {
    pub id: u64,
    pub user_id: u64,
    pub upload_request_id: Option<u64>,
    pub folder_id: Option<u64>,
    pub identifier: String,
    pub name: String,
    pub mime_type: Option<String>,
    pub size: u64,
    pub is_public: bool,
    pub expires_at: Timestamp,
    pub completed_at: Option<Timestamp>,
    #[default]
    pub staging_released: bool,
    pub prune_after: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[model]
pub struct UploadChunk {
    pub id: u64,
    pub upload_session_id: u64,
    pub chunk_index: u64,
    pub digest: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
