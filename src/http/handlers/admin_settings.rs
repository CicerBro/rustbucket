use std::io::Cursor;

use image::{ImageFormat, ImageReader, Limits};
use laravel::config::filesystems::DiskConfig;
use laravel::http::{NoContent, UploadedFile};
use laravel::inertia::{self, Page, props};
use laravel::model::update;
use laravel::prelude::*;
use laravel::validation::{Sometimes, invalid};

use crate::config::vault::Vault;
use crate::models::{BrandImage, InstanceSetting, InstanceSettings};

#[laravel::input(fills = InstanceSetting)]
#[validate(authenticated)]
pub struct UpdateSettings {
    #[validate(required, max_length(80))]
    display_name: Sometimes<String>,
    registration_open: Sometimes<bool>,
    guest_uploads_enabled: Sometimes<bool>,
    #[validate(min_value(0), max_value(9_007_199_254_740_991))]
    default_quota_bytes: Sometimes<Option<i64>>,
    thumbnails_enabled: Sometimes<bool>,
    folder_zip_enabled: Sometimes<bool>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewBrandImage {
    #[validate(required, mimes("png"), max_kilobytes(1024))]
    file: UploadedFile,
}

pub async fn show() -> laravel::Result<Page> {
    let config = laravel::config();
    let vault = config.section::<Vault>();
    let storage_driver = match config.filesystems.disks.get("vault") {
        Some(DiskConfig::Local(_)) => "local",
        Some(DiskConfig::S3(_)) => "s3",
        Some(DiskConfig::LaravelCloud(_)) => "laravel_cloud",
        Some(DiskConfig::ReadThrough(_)) => "read_through",
        None => "unconfigured",
    };

    Ok(inertia::render(
        "Admin/Settings",
        props! {
            settings => InstanceSettings::load().await?,
            max_file_bytes => vault.max_file_bytes,
            storage_driver => storage_driver,
            database_driver => config.database.default.as_str(),
        },
    ))
}

pub async fn update(Valid(mut input): Valid<UpdateSettings>) -> laravel::Result<Json<InstanceSettings>> {
    if let Sometimes::Present(name) = &mut input.display_name {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            invalid!(display_name => "Enter a display name.");
        }
        if trimmed.len() != name.len() {
            *name = trimmed.to_owned();
        }
    }
    let settings = InstanceSetting::query().filter(InstanceSetting::id.eq(InstanceSetting::ID));
    if matches!(input.default_quota_bytes, Sometimes::Present(_)) {
        update!(settings {
            quota_overridden: true,
            ..input
        })
        .await?;
    } else {
        update!(settings { ..input }).await?;
    }
    Ok(Json(InstanceSettings::load().await?))
}

pub async fn store_logo(Valid(input): Valid<NewBrandImage>) -> laravel::Result<Json<InstanceSettings>> {
    store_image(BrandImage::Logo, input.file).await
}

pub async fn store_favicon(Valid(input): Valid<NewBrandImage>) -> laravel::Result<Json<InstanceSettings>> {
    store_image(BrandImage::Favicon, input.file).await
}

pub async fn destroy_logo() -> laravel::Result<NoContent> {
    BrandImage::Logo.remove().await?;
    Ok(NoContent)
}

pub async fn destroy_favicon() -> laravel::Result<NoContent> {
    BrandImage::Favicon.remove().await?;
    Ok(NoContent)
}

pub async fn logo() -> laravel::Result<Response> {
    serve_image(BrandImage::Logo).await
}

pub async fn favicon() -> laravel::Result<Response> {
    serve_image(BrandImage::Favicon).await
}

async fn store_image(asset: BrandImage, file: UploadedFile) -> laravel::Result<Json<InstanceSettings>> {
    let contents = tokio::fs::read(file.path()).await?;
    let dimension = match asset {
        BrandImage::Logo => 1024,
        BrandImage::Favicon => 256,
    };
    let image = tokio::task::spawn_blocking(move || normalize_image(contents, dimension))
        .await
        .map_err(std::io::Error::other)?
        .map_err(|_| {
            laravel::abort_with(
                422,
                format!("Upload a valid PNG no larger than {dimension} × {dimension} pixels."),
            )
        })?;
    asset.save(image).await?;
    Ok(Json(InstanceSettings::load().await?))
}

fn normalize_image(contents: Vec<u8>, dimension: u32) -> image::ImageResult<Vec<u8>> {
    let mut limits = Limits::default();
    limits.max_image_width = Some(dimension);
    limits.max_image_height = Some(dimension);
    limits.max_alloc = Some(16 * 1024 * 1024);
    let mut reader = ImageReader::with_format(Cursor::new(contents), ImageFormat::Png);
    reader.limits(limits);
    let image = reader.decode()?;
    let mut encoded = Cursor::new(Vec::new());
    image.write_to(&mut encoded, ImageFormat::Png)?;
    Ok(encoded.into_inner())
}

async fn serve_image(asset: BrandImage) -> laravel::Result<Response> {
    Ok(Response::new(asset.contents().await?).with_headers([
        ("Content-Type", "image/png"),
        ("X-Content-Type-Options", "nosniff"),
        ("Cache-Control", "no-cache"),
    ]))
}
