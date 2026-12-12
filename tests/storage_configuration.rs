use laravel::config::filesystems::DiskConfig;

#[test]
fn vault_storage_defaults_to_local_and_accepts_explicit_local() {
    for value in ["", "local"] {
        let app = app::testing::configure()
            .with_envs([("VAULT_STORAGE_DISK", value)])
            .try_create()
            .unwrap();
        assert!(matches!(app.config().filesystems.disks["vault"], DiskConfig::Local(_)));
    }
}

#[test]
fn invalid_vault_configuration_stops_startup() {
    let invalid = |driver: &str| {
        app::testing::configure()
            .with_envs([("VAULT_STORAGE_DISK", driver), ("AWS_BUCKET", "")])
            .try_create()
            .unwrap_err()
            .to_string()
    };
    assert!(invalid("s33").contains("expected local or s3"));
    #[cfg(not(feature = "s3"))]
    assert!(invalid("s3").contains("--features s3"));
    #[cfg(feature = "s3")]
    assert!(invalid("s3").contains("AWS_BUCKET"));
}

#[cfg(feature = "s3")]
#[test]
fn s3_build_configures_the_requested_bucket_without_connecting() {
    let app = app::testing::configure()
        .with_envs([("VAULT_STORAGE_DISK", "s3"), ("AWS_BUCKET", "rustbucket-test")])
        .try_create()
        .unwrap();
    assert!(
        matches!(&app.config().filesystems.disks["vault"], DiskConfig::S3(disk) if disk.bucket == "rustbucket-test")
    );
}
