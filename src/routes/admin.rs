use laravel::auth::Authenticate;
use laravel::http::{Next, middleware};
use laravel::prelude::*;

use crate::http::handlers::admin_users;
use crate::models::UserPolicy;

pub fn routes(route: &mut Router) {
    route
        .prefix("/admin")
        .middleware((Authenticate, authorize))
        .group(|route| {
            route.get("/users", admin_users::index);
            route.post("/users", admin_users::store);
            route.get("/users/{id}", admin_users::show);
            route.patch("/users/{id}", admin_users::update);
        });
}

#[middleware]
async fn authorize(request: Request, next: Next) -> laravel::Result<Response> {
    request.authorize(UserPolicy::administer, ()).await?;

    Ok(next
        .run(request)
        .await
        .with_header("Cache-Control", "private, no-store"))
}
