use laravel::http::{Next, middleware};
use laravel::prelude::*;

use crate::models::UserPolicy;

#[middleware]
pub async fn authorize_admin(request: Request, next: Next) -> laravel::Result<Response> {
    request.authorize(UserPolicy::administer, ()).await?;

    Ok(next
        .run(request)
        .await
        .with_header("Cache-Control", "private, no-store"))
}
