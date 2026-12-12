use laravel::config::Section;

#[derive(Clone, Section)]
pub struct Vault {
    #[env("VAULT_MAX_FILE_BYTES", default = 1_073_741_824)]
    pub max_file_bytes: u64,
    #[env("VAULT_UPLOAD_REQUEST_MAX_FILE_BYTES", default = 68_719_476_736)]
    pub upload_request_max_file_bytes: u64,
    #[env("VAULT_MAX_STAGING_BYTES_PER_OWNER", default = 68_719_476_736)]
    pub max_staging_bytes_per_owner: u64,
    #[env("VAULT_DEFAULT_QUOTA_BYTES")]
    pub default_quota_bytes: Option<i64>,
}
