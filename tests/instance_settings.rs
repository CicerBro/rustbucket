use std::io::Cursor;

use app::models::{InstanceSettings, User};
use image::{DynamicImage, ImageFormat};
use laravel::http::client::Attachment;
use laravel::model::update;
use laravel::testing::prelude::*;

#[laravel::test]
async fn only_administrators_can_change_instance_settings(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;

    app.patch("/admin/settings")
        .json(json!({"registration_open": true}))
        .await
        .assert_unauthorized();
    app.patch("/admin/settings")
        .acting_as(&user)
        .json(json!({"registration_open": true}))
        .await
        .assert_forbidden();
    app.delete("/admin/settings/favicon")
        .acting_as(&user)
        .header("Accept", "application/json")
        .await
        .assert_forbidden();

    let settings = InstanceSettings::load().await?;
    assert!(!settings.registration_open);
    assert!(!settings.guest_uploads_enabled);
    assert!(settings.thumbnails_enabled);
    assert!(!settings.folder_zip_enabled);
    assert_eq!(settings.logo_url, None);
    assert_eq!(settings.favicon_url, None);
    Ok(())
}

#[laravel::test]
async fn admin_settings_persist_without_overwriting_omitted_fields(app: Application) -> laravel::Result<()> {
    let mut admin = User::factory().create().await?;
    update!(admin { is_admin: true }).await?;

    app.patch("/admin/settings")
        .acting_as(&admin)
        .json(json!({"display_name": "", "default_quota_bytes": -1}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["display_name", "default_quota_bytes"]);
    app.patch("/admin/settings")
        .acting_as(&admin)
        .json(json!({
            "display_name": " My Vault ",
            "registration_open": true,
            "guest_uploads_enabled": true,
            "default_quota_bytes": 1_073_741_824,
            "thumbnails_enabled": false,
            "folder_zip_enabled": true,
        }))
        .await
        .assert_ok()
        .assert_json_path("display_name", "My Vault")
        .assert_json_path("default_quota_bytes", 1_073_741_824);
    app.patch("/admin/settings")
        .acting_as(&admin)
        .json(json!({"default_quota_bytes": null}))
        .await
        .assert_ok()
        .assert_json_path("default_quota_bytes", json!(null));

    app.get("/admin/settings")
        .acting_as(&admin)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Admin/Settings")
        .equals("settings.display_name", "My Vault")
        .equals("settings.registration_open", true)
        .equals("settings.guest_uploads_enabled", true)
        .equals("settings.default_quota_bytes", json!(null))
        .equals("settings.thumbnails_enabled", false)
        .equals("settings.folder_zip_enabled", true);

    assert_eq!(InstanceSettings::default_quota_bytes().await?, None);
    assert!(!InstanceSettings::thumbnails_enabled().await?);
    Ok(())
}

#[laravel::test]
async fn branding_uses_valid_png_images_and_can_be_removed(app: Application) -> laravel::Result<()> {
    let mut admin = User::factory().create().await?;
    update!(admin { is_admin: true }).await?;

    app.get("/brand/favicon.png").await.assert_not_found();
    app.post("/admin/settings/favicon")
        .acting_as(&admin)
        .header("Accept", "application/json")
        .attach("file", Attachment::from_data("<svg></svg>", "favicon.png"))
        .await
        .assert_unprocessable()
        .assert_invalid(&["file"]);

    let mut png = Cursor::new(Vec::new());
    DynamicImage::new_rgba8(32, 32)
        .write_to(&mut png, ImageFormat::Png)
        .map_err(std::io::Error::other)?;
    let change = app
        .post("/admin/settings/favicon")
        .acting_as(&admin)
        .header("Accept", "application/json")
        .attach("file", Attachment::from_data(png.into_inner(), "favicon.png"))
        .await
        .assert_ok()
        .assert_json_path("logo_url", json!(null))
        .json();
    let url = change["favicon_url"].as_str().expect("updated favicon URL");
    assert!(url.starts_with("/brand/favicon.png?v="));
    app.get(url)
        .await
        .assert_ok()
        .assert_header("Content-Type", "image/png")
        .assert_header("X-Content-Type-Options", "nosniff");

    app.delete("/admin/settings/favicon")
        .acting_as(&admin)
        .await
        .assert_no_content();
    app.get(url).await.assert_not_found();
    Ok(())
}
