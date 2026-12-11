use laravel::auth::{Authenticate, RedirectIfAuthenticated};
use laravel::http::middleware::Throttle;
use laravel::prelude::*;

use crate::http::handlers::{api_keys, passkey_sessions, passkeys, password_confirmations, sessions};

pub fn routes(route: &mut Router) {
    route.middleware(RedirectIfAuthenticated).group(|route| {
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
    });
}
