use laravel::auth::Authenticate;
use laravel::http::middleware::Throttle;
use laravel::prelude::*;

use crate::http::handlers::{documentation, files, folder_shares, short_links, snippets, welcome};
use crate::routes::{admin, api, auth};

pub fn routes(route: &mut Router) {
    route.get("/", welcome::show);
    route.get("/docs", documentation::show);
    route.get("/docs/openapi.yaml", documentation::specification);
    route.get("/docs/scalar.js", documentation::script);
    route.get("/docs/reference.js", documentation::bootstrap);

    auth::routes(route);
    admin::routes(route);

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
