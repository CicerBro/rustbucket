use laravel::inertia::{self, Props, props};
use laravel::prelude::*;
use serde_json::json;

use crate::models::{InstanceSettings, User};

pub struct HandleInertiaRequests;

impl inertia::Middleware for HandleInertiaRequests {
    async fn share(&self, request: &Request) -> laravel::Result<Props> {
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
            name => inertia::lazy(async || -> laravel::Result<_> { Ok(InstanceSettings::for_page().await?.display_name) }),
            brand => inertia::lazy(async || -> laravel::Result<_> {
                let settings = InstanceSettings::for_page().await?;
                Ok(json!({
                    "logo_url": settings.logo_url,
                    "favicon_url": settings.favicon_url,
                }))
            }),
            registration_open => inertia::lazy(InstanceSettings::registration_available),
            guest_uploads_enabled => inertia::lazy(async || -> laravel::Result<_> { Ok(InstanceSettings::for_page().await?.guest_uploads_enabled) }),
            thumbnails_enabled => inertia::lazy(async || -> laravel::Result<_> { Ok(InstanceSettings::for_page().await?.thumbnails_enabled) }),
            status => request.session().ok().and_then(|session| session.get::<String>("status")),
        })
    }

    fn error_page(&self) -> Option<&str> {
        Some("Error")
    }
}
