use laravel::config::filesystems::{Filesystems, LocalDisk};
use laravel::config::{self, Env};

#[config::section]
fn filesystems(env: &Env) -> Filesystems {
    let mut filesystems = Filesystems::from_env(env);
    filesystems.add_disk(
        "vault",
        LocalDisk::new(
            env.get::<String>("VAULT_LOCAL_ROOT")
                .unwrap_or_else(|| "storage/app/vault".into()),
        ),
    );
    filesystems.add_disk("staging", LocalDisk::new("storage/app/staging"));

    if let Some(disk) = env
        .get::<String>("VAULT_STORAGE_DISK")
        .filter(|disk| disk == "s3")
        .and_then(|disk| filesystems.disks.get(&disk).cloned())
    {
        filesystems.add_disk("vault", disk);
    }

    filesystems
}
