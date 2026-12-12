use laravel::model::{model, row};
use laravel::time::Timestamp;
use serde::Serialize;

use crate::config::vault::Vault;

#[model]
pub struct InstanceSetting {
    pub id: u64,
    pub display_name: Option<String>,
    pub registration_open: bool,
    pub guest_uploads_enabled: bool,
    pub default_quota_bytes: Option<i64>,
    pub quota_overridden: bool,
    pub thumbnails_enabled: bool,
    pub folder_zip_enabled: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl InstanceSetting {
    pub const ID: u64 = 1;

    fn effective_quota(&self) -> Option<i64> {
        if self.quota_overridden {
            self.default_quota_bytes
        } else {
            laravel::config().section::<Vault>().default_quota_bytes
        }
    }
}

#[model]
struct InstanceBrandImage {
    id: u64,
    asset: String,
    version: String,
    #[serde(skip)]
    contents: Vec<u8>,
    created_at: Timestamp,
    updated_at: Timestamp,
}

#[derive(Clone, Copy)]
pub enum BrandImage {
    Logo,
    Favicon,
}

impl BrandImage {
    fn name(self) -> &'static str {
        match self {
            Self::Logo => "logo",
            Self::Favicon => "favicon",
        }
    }

    fn url(self, versions: &[String]) -> Option<String> {
        let asset = self.name();
        let prefix = format!("{asset}-");
        versions
            .iter()
            .find_map(|version| version.strip_prefix(&prefix))
            .map(|version| format!("/brand/{asset}.png?v={version}"))
    }

    pub async fn save(self, contents: Vec<u8>) -> laravel::Result<()> {
        let asset = self.name();
        let version = format!("{asset}-{}", uuid::Uuid::new_v4().simple());
        InstanceBrandImage::upsert(
            [row!(InstanceBrandImage {
                asset,
                version,
                contents
            })],
            [InstanceBrandImage::asset],
            (InstanceBrandImage::version, InstanceBrandImage::contents),
        )
        .await?;
        Ok(())
    }

    pub async fn remove(self) -> laravel::Result<()> {
        InstanceBrandImage::query()
            .filter(InstanceBrandImage::asset.eq(self.name()))
            .delete()
            .await?;
        Ok(())
    }

    pub async fn contents(self) -> laravel::Result<Vec<u8>> {
        Ok(InstanceBrandImage::query()
            .filter(InstanceBrandImage::asset.eq(self.name()))
            .first_or_fail()
            .await?
            .contents)
    }
}

#[derive(Clone, Serialize)]
pub struct InstanceSettings {
    pub display_name: String,
    pub registration_open: bool,
    pub guest_uploads_enabled: bool,
    pub default_quota_bytes: Option<i64>,
    pub thumbnails_enabled: bool,
    pub folder_zip_enabled: bool,
    pub logo_url: Option<String>,
    pub favicon_url: Option<String>,
}

impl InstanceSettings {
    pub(crate) async fn for_page() -> laravel::Result<Self> {
        laravel::once(async || Self::load().await).await
    }

    pub(crate) async fn registration_available() -> laravel::Result<bool> {
        laravel::once(async || {
            Ok(Self::for_page().await?.registration_open
                && super::User::query()
                    .filter(super::User::is_admin.eq(true))
                    .exists()
                    .await?)
        })
        .await
    }

    pub async fn default_quota_bytes() -> laravel::Result<Option<i64>> {
        Ok(InstanceSetting::find_or_fail(InstanceSetting::ID)
            .await?
            .effective_quota())
    }

    pub async fn thumbnails_enabled() -> laravel::Result<bool> {
        Ok(InstanceSetting::find_or_fail(InstanceSetting::ID)
            .await?
            .thumbnails_enabled)
    }

    pub async fn load() -> laravel::Result<Self> {
        let settings = InstanceSetting::find_or_fail(InstanceSetting::ID).await?;
        let versions = InstanceBrandImage::query().pluck(InstanceBrandImage::version).await?;
        let default_quota_bytes = settings.effective_quota();
        Ok(Self {
            display_name: settings
                .display_name
                .unwrap_or_else(|| laravel::config().app.name.clone()),
            registration_open: settings.registration_open,
            guest_uploads_enabled: settings.guest_uploads_enabled,
            default_quota_bytes,
            thumbnails_enabled: settings.thumbnails_enabled,
            folder_zip_enabled: settings.folder_zip_enabled,
            logo_url: BrandImage::Logo.url(&versions),
            favicon_url: BrandImage::Favicon.url(&versions),
        })
    }
}
