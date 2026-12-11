pub(crate) fn to(path: &str) -> String {
    format!(
        "{}/{}",
        laravel::config().app.url.trim_end_matches('/'),
        path.trim_start_matches('/')
    )
}
