use laravel::model::model;
use laravel::time::Timestamp;

#[model]
pub struct UploadRequest {
    pub id: u64,
    pub user_id: u64,
    #[serde(skip)]
    pub token: String,
    pub name: Option<String>,
    pub expires_at: Timestamp,
    #[serde(skip)]
    pub signed_expires_at: Option<Timestamp>,
    pub revoked_at: Option<Timestamp>,
    pub max_files: Option<u64>,
    pub max_bytes: Option<u64>,
    #[default]
    pub received_files: u64,
    #[default]
    pub received_bytes: u64,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl UploadRequest {
    pub(crate) fn can_reactivate(&self) -> bool {
        self.revoked_at.is_some() && !self.is_full()
    }

    pub(crate) fn is_open(&self) -> bool {
        self.revoked_at.is_none() && self.expires_at > laravel::now().timestamp()
    }

    pub(crate) fn is_full(&self) -> bool {
        self.max_files.is_some_and(|max| self.received_files >= max)
            || self.max_bytes.is_some_and(|max| self.received_bytes >= max)
    }
}
