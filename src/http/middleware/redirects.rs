use laravel::http::{Next, middleware};
use laravel::prelude::*;

#[middleware]
pub async fn relative_redirects(request: Request, next: Next) -> Response {
    let origin = request.origin();
    let response = next.run(request).await;
    if !response.status().is_redirection() {
        return response;
    }

    let Some(path) = response
        .headers()
        .get("location")
        .and_then(|value| value.to_str().ok())
        .and_then(|url| url.strip_prefix(&origin))
    else {
        return response;
    };

    // Browsers can interpret a second slash or backslash as the start of another host.
    if !path.starts_with('/') || path.starts_with("//") || path.starts_with("/\\") || path.contains('\t') {
        return response;
    }

    let path = path.to_owned();
    response.with_header("location", path)
}
