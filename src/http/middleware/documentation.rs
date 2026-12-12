use laravel::http::{Next, middleware};
use laravel::inertia;
use laravel::prelude::*;

#[middleware]
pub async fn serve_documentation(request: Request, next: Next) -> laravel::Result<Response> {
    let response = if request.header("X-Inertia") == Some("true") {
        let destination = request
            .uri()
            .path_and_query()
            .map_or(request.path(), |uri| uri.as_str());
        Response::new(inertia::location(destination)?)
    } else {
        next.run(request).await
    };

    Ok(response.with_header("cache-control", "private, no-store"))
}
