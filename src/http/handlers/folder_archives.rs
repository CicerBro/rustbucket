use laravel::http::{Download, IntoResponse};
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::stream::StreamExt;
use tokio_util::io::ReaderStream;

use crate::actions::folder_archives;
use crate::models::{Folder, InstanceSettings, User};

pub async fn index() -> laravel::Result<Page> {
    let zip_enabled = InstanceSettings::load().await?.folder_zip_enabled;
    Ok(inertia::render("Folders", props! { zip_enabled }))
}

pub async fn show(Authenticated(user): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<Response> {
    let folder = Folder::owned_or_fail(&user, id).await?;
    if !InstanceSettings::load().await?.folder_zip_enabled {
        return Err(laravel::abort_with(403, "Folder ZIP downloads are disabled."));
    }

    let (archive, slot) = folder_archives::build(&folder).await?;
    let length = archive.metadata()?.len();
    // Keep the slot occupied while the temporary archive is being downloaded.
    let contents = ReaderStream::new(tokio::fs::File::from_std(archive)).inspect(move |_| {
        let _slot = &slot;
    });

    Ok(Download::try_stream(format!("{}.zip", folder.name), contents)
        .into_response()
        .with_header("content-length", length)
        .with_header("cache-control", "private, no-store"))
}
