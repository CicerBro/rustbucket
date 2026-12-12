use laravel::inertia::{self, Props, props};
use laravel::prelude::*;
use serde_json::json;

use crate::models::{InstanceSettings, User};

pub struct HandleInertiaRequests;

impl inertia::Middleware for HandleInertiaRequests {
    async fn share(&self, request: &Request) -> laravel::Result<Props> {
        let settings = InstanceSettings::load().await?;
        let registration_open = settings.registration_available().await?;
        let user: Option<User> = request.user().await?;
        let user = user.map(|user| {
            json!({
                "id": user.id,
                "name": user.name,
                "email": user.email,
                "is_admin": user.is_admin,
            })
        });

        Ok(props! {
            auth => json!({ "user": user }),
            name => settings.display_name,
            brand => json!({
                "logo_url": settings.logo_url,
                "favicon_url": settings.favicon_url,
            }),
            registration_open,
            guest_uploads_enabled => settings.guest_uploads_enabled,
            thumbnails_enabled => settings.thumbnails_enabled,
            status => request.session().ok().and_then(|session| session.get::<String>("status")),
        })
    }

    fn error_page(&self) -> Option<&str> {
        Some("Error")
    }
}
