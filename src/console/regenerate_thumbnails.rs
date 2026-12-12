use laravel::console::{Console, command};
use laravel::stream::TryStreamExt;

use crate::jobs::file_thumbnail;
use crate::models::{InstanceSettings, StoredFile};

/// Regenerate thumbnails for stored images.
#[command("app:thumbnails:regenerate")]
pub async fn regenerate_thumbnails(
    /// Regenerate every supported thumbnail, including existing ones.
    #[arg(long)]
    all: bool,
    /// Generate only missing thumbnails (the default).
    #[arg(long, conflicts_with = "all")]
    missing: bool,
    console: &mut Console,
) -> laravel::Result<()> {
    if !InstanceSettings::thumbnails_enabled().await? {
        console.warn("Thumbnail generation is disabled in instance settings.");
        return Ok(());
    }

    let replace_existing = all && !missing;
    let mut files = StoredFile::query()
        .filter(StoredFile::is_deleting.eq(false))
        .lazy_by_id(100);
    let mut generated = 0;

    while let Some(file) = files.try_next().await? {
        if file_thumbnail::generate(&file, replace_existing).await? {
            generated += 1;
        }
    }

    console.success(format!("Thumbnails generated: {generated}"));
    Ok(())
}
