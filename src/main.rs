use std::process::ExitCode;

// mimalloc handles a server's many small, short-lived allocations across threads faster than the system allocator...
#[global_allocator]
static GLOBAL: mimalloc::MiMalloc = mimalloc::MiMalloc;

fn main() -> ExitCode {
    #[cfg(feature = "container")]
    if std::env::args_os()
        .nth(1)
        .is_some_and(|argument| argument == "container:serve")
        && let Err(error) = unpack_container_assets()
    {
        eprintln!("Failed to unpack Rustbucket assets: {error}");
        return ExitCode::FAILURE;
    }

    app::configure().run()
}

#[cfg(feature = "container")]
fn unpack_container_assets() -> zip::result::ZipResult<()> {
    let assets = include_bytes!(env!("RUSTBUCKET_CONTAINER_ASSETS"));
    let base_path = std::env::var_os("APP_BASE_PATH").unwrap_or_else(|| ".".into());
    zip::ZipArchive::new(std::io::Cursor::new(assets))?.extract(base_path)
}
