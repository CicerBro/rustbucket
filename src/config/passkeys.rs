use webauthn_rs::prelude::{Url, Webauthn, WebauthnBuilder};

pub fn relying_party() -> laravel::Result<Webauthn> {
    let config = laravel::config();
    let unavailable = || laravel::abort_with(503, "Configure APP_URL with HTTPS or localhost to use passkeys.");
    let url = Url::parse(&config.app.url).map_err(|_| unavailable())?;
    let domain = url.domain().ok_or_else(unavailable)?;
    if url.scheme() != "https" && !(url.scheme() == "http" && domain == "localhost") {
        return Err(unavailable());
    }

    let origin = Url::parse(&url.origin().ascii_serialization()).map_err(|_| unavailable())?;
    WebauthnBuilder::new(domain, &origin)
        .and_then(|builder| builder.rp_name(&config.app.name).build())
        .map_err(|_| unavailable())
}
