use laravel::auth::Auth;
use laravel::http::{IntoResponse, NoContent};
use laravel::prelude::*;

use super::{default_theme, script_response, syntax, visible_snippet};
use crate::models::User;

pub async fn show(auth: Auth<User>, Params(identifier): Params<String>) -> laravel::Result<Response> {
    let snippet = visible_snippet(&identifier, auth.id().await?).await?;
    let response = match syntax::highlight(&snippet.language, snippet.content, default_theme()).await {
        Some(markup) => Json(markup).into_response(),
        None => NoContent.into_response(),
    };

    Ok(response.with_headers([
        ("cache-control", "no-store"),
        ("x-content-type-options", "nosniff"),
        ("x-robots-tag", "noindex"),
    ]))
}

pub async fn script() -> Response {
    script_response(include_str!("../../../../resources/js/snippet-highlight.js"))
}
