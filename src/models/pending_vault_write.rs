use laravel::model::model;
use laravel::time::Timestamp;

#[model]
pub(crate) struct PendingVaultWrite {
    pub id: u64,
    pub storage_key: String,
    pub guest_size: Option<u64>,
    #[default]
    pub reclaiming: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
