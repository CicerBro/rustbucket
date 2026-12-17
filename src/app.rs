use laravel::foundation::ApplicationBuilder;
use laravel::http::middleware::TrimStrings;
use laravel::{Application, inertia};

use crate::http::guards::ActiveUsers;
use crate::http::middleware::{HandleInertiaRequests, relative_redirects};
use crate::routes;

laravel::db::migrations!(fn migrations = "database/migrations");

pub fn configure() -> ApplicationBuilder {
    Application::configure()
        .with_migrations(migrations())
        .with_schema(laravel::db::schema!("database/schema"))
        .with_views(|views, _| {
            #[cfg(debug_assertions)]
            let snippets = laravel::embed!("resources/views/snippets");
            #[cfg(not(debug_assertions))]
            let snippets = laravel::embed::Embedded::__new(
                "resources/views/snippets",
                &[
                    ("layout.html", include_bytes!("../resources/views/snippets/layout.html")),
                    ("show.html", include_bytes!("../resources/views/snippets/show.html")),
                ],
            );
            views.namespace("snippets", snippets);
        })
        .booted(async |_| {
            tracing::info!(
                driver = crate::config::filesystems::vault_driver(),
                "Vault storage configured"
            );
        })
        .with_auth(|auth, _| {
            auth.session::<ActiveUsers>();
        })
        .with_routing(|routing, _| {
            routing.web(routes::web::routes).api(routes::api::routes).health("/up");
        })
        .with_errors(|errors, _| {
            errors.dont_flash(["code"]);
        })
        .with_middleware(|middleware, _| {
            middleware.replace(TrimStrings::except(["content"]));
            middleware.web(|web| {
                web.append(relative_redirects);
                web.append(inertia::middleware(HandleInertiaRequests));
            });
        })
}

pub fn create() -> Application {
    configure().create()
}
