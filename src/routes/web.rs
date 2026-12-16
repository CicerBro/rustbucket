use laravel::auth::{Authenticate, RedirectIfAuthenticated};
use laravel::http::middleware::{LimitUploads, Throttle, Timeout};
use laravel::prelude::*;

use crate::http::handlers::{
    admin_dashboard, admin_settings, admin_users, api_keys, collections, dashboard, documentation, file_deletions,
    file_pages, file_thumbnails, files, folder_files, folder_shares, passkey_sessions, passkeys,
    password_confirmations, profiles, quarantine, registrations, requested_uploads, sessions, settings, short_links,
    snippets, two_factor_authentication, two_factor_challenges, upload_request_activations, upload_requests, welcome,
};
use crate::http::middleware::{authorize_admin, serve_documentation, validate_upload_request_signature};
use crate::routes::api;

pub fn routes(route: &mut Router) {
    route.get("/", welcome::show);
    route.middleware((Authenticate, serve_documentation)).group(|route| {
        route.get("/docs", documentation::show);
        route.get("/docs/openapi.yaml", documentation::specification);
        route.get("/docs/scalar.js", documentation::script);
    });
    route.get("/brand/logo.png", admin_settings::logo);
    route.get("/brand/favicon.png", admin_settings::favicon);
    route
        .post("/uploads/guest", quarantine::store)
        .middleware(Throttle::per_minute(5).bucket("guest-uploads"))
        .middleware(LimitUploads::megabytes(17));
    route.middleware(validate_upload_request_signature).group(|route| {
        let link = "/upload-request/{token}";
        route.get(link, requested_uploads::show);
        route
            .post(link, requested_uploads::store)
            .middleware(Throttle::per_minute(30).bucket("upload-request-start"))
            .middleware(LimitUploads::megabytes(1));
        route
            .put(link, requested_uploads::update)
            .middleware(Throttle::per_minute(600).bucket("upload-request-chunks"))
            .middleware(LimitUploads::megabytes(5))
            .middleware(Timeout::after(2.minutes()));
        route
            .patch(link, requested_uploads::complete)
            .middleware(Throttle::per_minute(30).bucket("upload-request-complete"))
            .middleware(LimitUploads::megabytes(1))
            .middleware(Timeout::after(91.minutes()));
        route
            .delete(link, requested_uploads::destroy)
            .middleware(Throttle::per_minute(30).bucket("upload-request-cancel"))
            .middleware(LimitUploads::megabytes(1));
    });

    route.middleware(RedirectIfAuthenticated).group(|route| {
        route.get("/login", sessions::create);
        route.get("/register", registrations::create);
        route
            .post("/register", registrations::store)
            .middleware(Throttle::per_minute(5).bucket("registration"));
        route
            .post("/login", sessions::store)
            .middleware(Throttle::per_minute(6).bucket("password-login"));
        route.get("/two-factor-challenge", two_factor_challenges::create);
        route
            .post("/two-factor-challenge", two_factor_challenges::store)
            .middleware(Throttle::per_minute(15).bucket("two-factor-challenge"));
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
        route.patch("/user", profiles::update);
        route
            .post("/user/password-confirmation", password_confirmations::store)
            .middleware(Throttle::per_minute(6).bucket("password-confirmation"));
        route.get("/user/two-factor-authentication", two_factor_authentication::show);
        route
            .post("/user/two-factor-authentication", two_factor_authentication::store)
            .middleware(Throttle::per_minute(6).bucket("two-factor-setup"));
        route.post(
            "/user/confirmed-two-factor-authentication",
            two_factor_authentication::confirm,
        );
        route.delete("/user/two-factor-authentication", two_factor_authentication::destroy);
        route.post(
            "/user/two-factor-recovery-codes",
            two_factor_authentication::regenerate_recovery_codes,
        );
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
        route.get("/dashboard/files", file_pages::index);
        route.get("/dashboard/files/{id}", file_pages::show);
        route.get("/dashboard/gallery", file_pages::gallery);
        route.redirect("/dashboard/folders", "/dashboard/files");
        route.get("/dashboard/snippets", collections::snippets);
        route.get("/dashboard/short-links", collections::short_links);
        route.get("/dashboard/upload-requests", upload_requests::index);
        route.post("/dashboard/upload-requests", upload_requests::store);
        route.patch("/dashboard/upload-requests/{id}", upload_requests::update);
        route.delete("/dashboard/upload-requests/{id}", upload_requests::destroy);
        route.post(
            "/dashboard/upload-requests/{id}/activation",
            upload_request_activations::store,
        );
        route.redirect("/dashboard/quarantine", "/dashboard/upload-requests");
        route.get("/dashboard/library", collections::show);
        route.get("/settings", settings::show);
    });

    route
        .prefix("/admin")
        .middleware((Authenticate, authorize_admin))
        .group(|route| {
            route.get("/", admin_dashboard::show);
            route.get("/settings", admin_settings::show);
            route.patch("/settings", admin_settings::update);
            route
                .post("/settings/logo", admin_settings::store_logo)
                .middleware(LimitUploads::megabytes(3));
            route.delete("/settings/logo", admin_settings::destroy_logo);
            route
                .post("/settings/favicon", admin_settings::store_favicon)
                .middleware(LimitUploads::megabytes(3));
            route.delete("/settings/favicon", admin_settings::destroy_favicon);
            route.get("/quarantine", quarantine::admin_show);
            route.get("/quarantine/items", quarantine::admin_index);
            route.get("/quarantine/{id}/download", quarantine::admin_download);
            route.post("/quarantine/{id}/approval", quarantine::admin_approve);
            route.delete("/quarantine/{id}", quarantine::admin_destroy);
            route.get("/users", admin_users::index);
            route.post("/users", admin_users::store);
            route.get("/users/{id}", admin_users::show);
            route.patch("/users/{id}", admin_users::update);
            route.delete("/users/{id}", admin_users::destroy);
        });

    route
        .prefix("/library")
        .middleware(Authenticate)
        .middleware(Throttle::per_minute(240).bucket("library-web"))
        .group(|route| {
            api::library(route);
            route
                .put("/folders/{folder}/files", folder_files::update)
                .middleware(LimitUploads::megabytes(1));
            route
                .put("/files/{id}/thumbnail", file_thumbnails::store)
                .middleware(LimitUploads::megabytes(2));
            route
                .delete("/files", file_deletions::destroy)
                .middleware(LimitUploads::megabytes(1));
        });

    route
        .get("/library/files/{id}/preview", file_pages::preview)
        .middleware(Authenticate);
    route
        .prefix("/library/quarantine")
        .middleware(Authenticate)
        .group(|route| {
            route.get("/items", quarantine::index);
            route.get("/{id}/download", quarantine::download);
            route.post("/{id}/approval", quarantine::approve);
            route.delete("/{id}", quarantine::destroy);
        });

    route.get("/f/{identifier}", files::shared);
    route.get("/s/{identifier}", snippets::shared);
    route.get("/s/{identifier}/highlight", snippets::highlights::show);
    route.get("/s/{identifier}/raw", snippets::raw);
    route.get("/s/assets/copy.js", snippets::copy_script);
    route.get("/s/assets/highlight.js", snippets::highlights::script);
    route.get("/a/{token}", folder_shares::show);
    route.get("/l/{identifier}", short_links::redirect);

    route.fallback(async || laravel::abort(404));
}
