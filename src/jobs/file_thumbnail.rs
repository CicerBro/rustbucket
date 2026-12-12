use std::io::Cursor;

use image::codecs::webp::WebPEncoder;
use image::error::{DecodingError, ImageFormatHint};
use image::{DynamicImage, ExtendedColorType, ImageDecoder, ImageError, ImageReader, Limits};
use laravel::cache;
use laravel::prelude::*;
use laravel::queue::{Queueable, job};
use laravel::storage::{self, Bytes, NotFound};
use laravel::validation::invalid;
use tokio::sync::{Semaphore, SemaphorePermit};

use crate::models::{InstanceSettings, StoredFile};
use crate::support::file_categories::PreviewKind;

const MAX_INPUT_BYTES: u64 = 8 * 1024 * 1024;
const MAX_INPUT_DIMENSION: u32 = 4096;
const MAX_DECODE_BYTES: u64 = 64 * 1024 * 1024;
const MAX_HEIF_CANVAS_PIXELS: u64 = 64 * 1024 * 1024;
const THUMBNAIL_DIMENSION: u32 = 512;
static GENERATION_SLOTS: Semaphore = Semaphore::const_new(2);

#[derive(Queueable)]
pub struct FileThumbnail {
    pub file_id: u64,
}

#[job(name = "files.thumbnail", tries = 3, backoff = [10.seconds(), 1.minutes()], timeout = 45.seconds())]
impl FileThumbnail {
    pub async fn handle(self) -> laravel::Result<()> {
        if !InstanceSettings::thumbnails_enabled().await? {
            return Ok(());
        }
        let Some(file) = StoredFile::find(self.file_id).await? else {
            return Ok(());
        };
        generate(&file, false).await?;
        Ok(())
    }
}

pub(crate) async fn generate(file: &StoredFile, replace_existing: bool) -> laravel::Result<bool> {
    if file.is_deleting || !supports_thumbnail(file) {
        return Ok(false);
    }

    let disk = storage::disk("vault")?;
    if !replace_existing && disk.exists(&storage_path(file)).await? {
        return Ok(false);
    }

    let slot = GENERATION_SLOTS.acquire().await.map_err(std::io::Error::other)?;
    let source = match disk.get_with_limit(&file.storage_path(), MAX_INPUT_BYTES).await {
        Ok(source) => source,
        Err(error) if error.is::<NotFound>() => return Ok(false),
        Err(error) => return Err(error),
    };
    let Ok(thumbnail) = encode(source, slot).await? else {
        return Ok(false);
    };

    save(file, thumbnail, replace_existing).await
}

pub(crate) async fn dispatch(file: &StoredFile) {
    if !supports_thumbnail(file) {
        return;
    }

    let result: laravel::Result<()> = async {
        if InstanceSettings::thumbnails_enabled().await? {
            (FileThumbnail { file_id: file.id }).dispatch().await?;
        }
        Ok(())
    }
    .await;
    if let Err(error) = result {
        laravel::report(error);
    }
}

pub(crate) fn file_lock(storage_key: &str) -> laravel::Result<cache::Lock> {
    Ok(cache::store("database")?.lock(&format!("rustbucket:file:{storage_key}"), 2.minutes()))
}

pub(crate) fn storage_path(file: &StoredFile) -> String {
    format!("thumbnails/{}.webp", file.storage_key)
}

pub(crate) fn supports_thumbnail(file: &StoredFile) -> bool {
    file.size <= MAX_INPUT_BYTES
        && matches!(
            file.mime_type.as_str(),
            "image/heic" | "image/heif" | "image/jpeg" | "image/png" | "image/webp"
        )
}

pub(crate) fn accepts_browser_thumbnail(file: &StoredFile) -> bool {
    PreviewKind::for_mime_type(&file.mime_type) == Some(PreviewKind::Video)
}

pub(crate) async fn store_browser_thumbnail(file: &StoredFile, source: Vec<u8>) -> laravel::Result<()> {
    let slot = GENERATION_SLOTS.acquire().await.map_err(std::io::Error::other)?;
    let Ok(thumbnail) = encode(source.into(), slot).await? else {
        invalid!(file => "The thumbnail could not be decoded.");
    };

    save(file, thumbnail, false).await?;
    Ok(())
}

async fn save(file: &StoredFile, thumbnail: Vec<u8>, replace_existing: bool) -> laravel::Result<bool> {
    let disk = storage::disk("vault")?;
    let path = storage_path(file);
    file_lock(&file.storage_key)?
        .block(2.seconds())
        .get(async || {
            let exists = StoredFile::query()
                .filter(
                    StoredFile::id.eq(file.id)
                        & StoredFile::storage_key.eq(&file.storage_key)
                        & StoredFile::is_deleting.eq(false),
                )
                .exists()
                .await?;
            if !exists || (!replace_existing && disk.exists(&path).await?) {
                return Ok(false);
            }
            disk.put(&path, thumbnail).await?;
            Ok(true)
        })
        .await
}

async fn encode(source: Bytes, slot: SemaphorePermit<'static>) -> laravel::Result<image::ImageResult<Vec<u8>>> {
    Ok(tokio::task::spawn_blocking(move || {
        // Keep the slot until the encoder stops, even if its caller times out.
        let _slot = slot;
        render(&source)
    })
    .await
    .map_err(std::io::Error::other)?)
}

fn render(source: &[u8]) -> image::ImageResult<Vec<u8>> {
    if source.len() >= 12
        && matches!(
            heifer::check_file_type(source),
            heifer::FileTypeResult::Supported | heifer::FileTypeResult::MayBe
        )
    {
        let decode = heifer::Options::new()
            .with_max_threads(1)
            .with_max_pixels(MAX_DECODE_BYTES / 4)
            .with_fallback_to_coded_color(true);
        let options = heifer::PreviewOptions::new(THUMBNAIL_DIMENSION, THUMBNAIL_DIMENSION)
            .with_decode_options(decode)
            .with_max_canvas_pixels(MAX_HEIF_CANVAS_PIXELS);
        let preview = heifer::decode_preview_rgba8(source, &options)
            .map_err(|error| ImageError::Decoding(DecodingError::new(ImageFormatHint::Name("HEIF".into()), error)))?;

        return encode_webp(&preview.data, preview.width, preview.height);
    }

    let mut reader = ImageReader::new(Cursor::new(source)).with_guessed_format()?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(MAX_INPUT_DIMENSION);
    limits.max_image_height = Some(MAX_INPUT_DIMENSION);
    limits.max_alloc = Some(MAX_DECODE_BYTES);
    reader.limits(limits.clone());

    let mut decoder = reader.into_decoder()?;
    limits.reserve(decoder.total_bytes())?;
    let orientation = decoder.orientation()?;
    let image = DynamicImage::from_decoder(decoder)?;
    let mut resized = image.thumbnail(THUMBNAIL_DIMENSION, THUMBNAIL_DIMENSION);
    resized.apply_orientation(orientation);
    let resized = resized.into_rgba8();
    encode_webp(resized.as_raw(), resized.width(), resized.height())
}

fn encode_webp(pixels: &[u8], width: u32, height: u32) -> image::ImageResult<Vec<u8>> {
    let mut encoded = Vec::new();
    WebPEncoder::new_lossless(&mut encoded).encode(pixels, width, height, ExtendedColorType::Rgba8)?;
    Ok(encoded)
}
