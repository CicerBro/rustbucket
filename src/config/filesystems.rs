use std::str::FromStr;

use laravel::config::filesystems::{DiskConfig, Filesystems, LocalDisk};
use laravel::config::{self, Env};

#[derive(Default)]
enum VaultDisk {
    #[default]
    Local,
    #[cfg(feature = "s3")]
    S3,
}

impl FromStr for VaultDisk {
    type Err = &'static str;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value {
            "local" => Ok(Self::Local),
            #[cfg(feature = "s3")]
            "s3" => Ok(Self::S3),
            #[cfg(not(feature = "s3"))]
            "s3" => Err("S3 storage requires a build with --features s3"),
            _ => Err("expected local or s3"),
        }
    }
}

#[config::section]
fn filesystems(env: &Env) -> Filesystems {
    let mut filesystems = Filesystems::from_env(env);
    let vault = match env.get::<VaultDisk>("VAULT_STORAGE_DISK").unwrap_or_default() {
        VaultDisk::Local => DiskConfig::Local(LocalDisk::new(
            env.get::<String>("VAULT_LOCAL_ROOT")
                .unwrap_or_else(|| "storage/app/vault".into()),
        )),
        #[cfg(feature = "s3")]
        VaultDisk::S3 => {
            env.require::<String>("AWS_BUCKET");
            DiskConfig::S3(laravel::config::filesystems::S3Disk::from_env(env))
        }
    };
    filesystems.add_disk("vault", vault);
    filesystems.add_disk("staging", LocalDisk::new("storage/app/staging"));
    filesystems
}

pub(crate) fn vault_driver() -> &'static str {
    match laravel::config().filesystems.disks.get("vault") {
        Some(DiskConfig::Local(_)) => "local",
        Some(DiskConfig::S3(_)) => "s3",
        Some(DiskConfig::LaravelCloud(_)) => "laravel_cloud",
        Some(DiskConfig::ReadThrough(_)) => "read_through",
        None => "unconfigured",
    }
}
