use std::io::Read;
use std::sync::LazyLock;

use flate2::read::GzDecoder;
use laravel::prelude::*;
use laravel::view::Html;

const SCALAR: &[u8] = include_bytes!("../../../resources/docs/scalar/standalone-1.88.0.js.gz");
static SCALAR_DECODED: LazyLock<Vec<u8>> = LazyLock::new(|| {
    let mut script = Vec::new();
    GzDecoder::new(SCALAR)
        .read_to_end(&mut script)
        .expect("the bundled Scalar script is a valid gzip file");
    script
});

pub async fn show() -> Response {
    Response::new(Html::raw(include_str!("../../../resources/docs/reference.html"))).with_headers([
        ("content-security-policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"),
        ("referrer-policy", "no-referrer"),
        ("x-content-type-options", "nosniff"),
        ("x-frame-options", "DENY"),
    ])
}

pub async fn specification() -> Response {
    Response::new(include_str!("../../../resources/docs/openapi.yaml"))
        .with_header("content-type", "application/yaml; charset=utf-8")
}

pub async fn script(request: Request) -> Response {
    let gzip = request.header("accept-encoding").is_some_and(accepts_gzip);
    let bytes = if gzip { SCALAR } else { SCALAR_DECODED.as_slice() };
    let response = Response::new(bytes).with_headers([
        ("content-type", "text/javascript; charset=utf-8"),
        ("x-content-type-options", "nosniff"),
        ("vary", "Accept-Encoding"),
        ("cache-control", "private, max-age=86400"),
    ]);

    if gzip {
        response.with_header("content-encoding", "gzip")
    } else {
        response
    }
}

pub async fn bootstrap() -> Response {
    Response::new(include_str!("../../../resources/docs/reference.js"))
        .with_header("content-type", "text/javascript; charset=utf-8")
}

fn accepts_gzip(encodings: &str) -> bool {
    encodings.split(',').any(|encoding| {
        let mut parts = encoding.trim().split(';');
        parts
            .next()
            .is_some_and(|name| name.trim().eq_ignore_ascii_case("gzip"))
            && parts
                .find_map(|parameter| parameter.trim().strip_prefix("q="))
                .is_none_or(|quality| quality.parse::<f32>().is_ok_and(|quality| quality > 0.0))
    })
}
