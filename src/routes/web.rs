use laravel::auth::{Authenticate, RedirectIfAuthenticated};
use laravel::http::middleware::Throttle;
use laravel::prelude::*;

use crate::http::handlers::{
    admin_dashboard, admin_settings, admin_users, api_keys, dashboard, documentation, files, folder_shares,
    passkey_sessions, passkeys, password_confirmations, sessions, settings, short_links, snippets, welcome,
};
use crate::http::middleware::authorize_admin;
use crate::routes::api;

pub fn routes(route: &mut Router) {
    route.get("/", welcome::show);
    route.get("/docs", documentation::show);
    route.get("/docs/openapi.yaml", documentation::specification);
    route.get("/docs/scalar.js", documentation::script);

    route.middleware(RedirectIfAuthenticated).group(|route| {
        route.get("/login", sessions::create);
        route
            .post("/login", sessions::store)
            .middleware(Throttle::per_minute(6).bucket("password-login"));
        route
            .post("/login/passkey/options", passkey_sessions::create)
            .middleware(Throttle::per_minute(10).bucket("passkey-login-options"));
        route
            .post("/login/passkey", passkey_sessions::store)
            .middleware(Throttle::per_minute(10).bucket("passkey-login"));
    });

    route.middleware(Authenticate).group(|route| {
        route.post("/logout", sessions::destroy);
        route.get("/user", sessions::show);
        route
            .post("/user/password-confirmation", password_confirmations::store)
            .middleware(Throttle::per_minute(6).bucket("password-confirmation"));
        route.get("/user/passkeys", passkeys::index);
        route
            .post("/user/passkeys/options", passkeys::create)
            .middleware(Throttle::per_minute(10).bucket("passkey-registration-options"));
        route
            .post("/user/passkeys", passkeys::store)
            .middleware(Throttle::per_minute(10).bucket("passkey-registration"));
        route.delete("/user/passkeys/{id}", passkeys::destroy);
        route.get("/user/api-keys", api_keys::index);
        route
            .post("/user/api-keys", api_keys::store)
            .middleware(Throttle::per_minute(6).bucket("api-key-issue"));
        route.delete("/user/api-keys/{id}", api_keys::destroy);

        route.get("/dashboard", dashboard::show);
        route.inertia("/dashboard/library", "Library");
        route.get("/settings", settings::show);
    });

    route
        .prefix("/admin")
        .middleware((Authenticate, authorize_admin))
        .group(|route| {
            route.get("/", admin_dashboard::show);
            route.get("/settings", admin_settings::show);
            route.get("/users", admin_users::index);
            route.post("/users", admin_users::store);
            route.get("/users/{id}", admin_users::show);
            route.patch("/users/{id}", admin_users::update);
        });

    route
        .prefix("/library")
        .middleware(Authenticate)
        .middleware(Throttle::per_minute(240).bucket("library-web"))
        .group(api::library);

    route.get("/f/{identifier}", files::shared);
    route.get("/s/{identifier}", snippets::shared);
    route.get("/s/{identifier}/raw", snippets::raw);
    route.get("/a/{token}", folder_shares::show);
    route.get("/l/{identifier}", short_links::redirect);

    route.fallback(async || laravel::abort(404));
}
