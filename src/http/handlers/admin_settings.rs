use laravel::config::filesystems::DiskConfig;
use laravel::inertia::{self, Page, props};

use crate::config::vault::Vault;

pub async fn show() -> Page {
    let config = laravel::config();
    let vault = config.section::<Vault>();
    let storage_driver = match config.filesystems.disks.get("vault") {
        Some(DiskConfig::Local(_)) => "local",
        Some(DiskConfig::S3(_)) => "s3",
        Some(DiskConfig::LaravelCloud(_)) => "laravel_cloud",
        Some(DiskConfig::ReadThrough(_)) => "read_through",
        None => "unconfigured",
    };

    inertia::render(
        "Admin/Settings",
        props! {
            max_file_bytes => vault.max_file_bytes,
            default_quota_bytes => vault.default_quota_bytes,
            storage_driver => storage_driver,
            database_driver => config.database.default.as_str(),
        },
    )
}
