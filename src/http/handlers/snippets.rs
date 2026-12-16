pub mod highlights;
mod syntax;

use laravel::auth::Auth;
use laravel::db;
use laravel::http::{Created, IntoResponse, NoContent};
use laravel::model::{create, update};
use laravel::pagination::Paginator;
use laravel::prelude::*;
use laravel::time::Timestamp;
use laravel::validation::{Field, RuleError, Sometimes, ValidationRule};
use laravel::view::View;
use serde::Serialize;
use two_face::theme::EmbeddedThemeName;

use crate::config::snippets::SnippetAppearance;
use crate::models::{InstanceSettings, Snippet, User};
use crate::support::public_url;
use syntax::Language;

#[laravel::input(fills = Snippet)]
#[validate(authenticated)]
pub struct StoreSnippet {
    #[validate(required, max_length(255))]
    title: String,
    #[validate(required, max_length(65536))]
    content: String,
    #[validate(required, max_length(100), SupportedLanguage)]
    language: Sometimes<String>,
    is_public: Sometimes<bool>,
}

#[laravel::input(fills = Snippet)]
#[validate(authenticated)]
pub struct UpdateSnippet {
    #[validate(required, max_length(255))]
    title: Sometimes<String>,
    #[validate(required, max_length(65536))]
    content: Sometimes<String>,
    #[validate(required, max_length(100), SupportedLanguage)]
    language: Sometimes<String>,
    is_public: Sometimes<bool>,
}

#[derive(Serialize)]
pub struct SnippetResource {
    #[serde(flatten)]
    metadata: SnippetMetadata,
    #[serde(skip_serializing_if = "Option::is_none")]
    content: Option<String>,
    preview_url: String,
    url: Option<String>,
    raw_url: Option<String>,
}

#[derive(db::FromRow, Serialize)]
struct SnippetMetadata {
    id: u64,
    identifier: String,
    title: String,
    language: String,
    is_public: bool,
    created_at: Timestamp,
    updated_at: Timestamp,
}

pub async fn index(Authenticated(user): Authenticated<User>) -> laravel::Result<Json<Paginator<SnippetResource>>> {
    let snippets = db::table("snippets")
        .select((
            Snippet::id,
            Snippet::identifier,
            Snippet::title,
            Snippet::language,
            Snippet::is_public,
            Snippet::created_at,
            Snippet::updated_at,
        ))
        .filter(Snippet::user_id.eq(user.id))
        .order_by(Snippet::id.desc())
        .paginate::<SnippetMetadata>(25)
        .await?
        .map(|metadata| SnippetResource::new(metadata, None));

    Ok(Json(snippets))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(mut input): Valid<StoreSnippet>,
) -> laravel::Result<Created<SnippetResource>> {
    normalize_language(&mut input.language);
    let snippet = create!(Snippet {
        user_id: user.id,
        identifier: laravel::str::random(24),
        ..input
    })
    .await?;

    Ok(Created(snippet.into()))
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
) -> laravel::Result<Json<SnippetResource>> {
    let snippet = owned_snippet(id, user.id).await?;

    Ok(Json(snippet.into()))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
    Valid(mut input): Valid<UpdateSnippet>,
) -> laravel::Result<Json<SnippetResource>> {
    let mut snippet = owned_snippet(id, user.id).await?;
    normalize_language(&mut input.language);
    update!(snippet { ..input }).await?;

    Ok(Json(snippet.into()))
}

pub async fn destroy(Authenticated(user): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<NoContent> {
    owned_snippet(id, user.id).await?.delete().await?;

    Ok(NoContent)
}

pub async fn languages() -> Json<&'static [Language]> {
    Json(syntax::languages())
}

pub async fn shared(auth: Auth<User>, Params(identifier): Params<String>) -> laravel::Result<View> {
    let Snippet {
        title,
        content,
        language,
        is_public,
        ..
    } = visible_snippet(&identifier, auth.id().await?).await?;

    let theme = default_theme();
    let language_name = syntax::language_name(&language).unwrap_or(&language);
    let settings = InstanceSettings::load().await?;
    let app = &laravel::config().app;
    let hot_assets = app
        .debug
        .then(|| std::fs::read_to_string(app.public_path("hot")).ok())
        .flatten();
    let font_origin = hot_assets
        .as_deref()
        .and_then(|value| url::Url::parse(value.trim()).ok())
        .filter(|url| matches!(url.scheme(), "http" | "https"))
        .map(|url| url.origin().ascii_serialization());
    let page = view(
        "snippets::show",
        data! {
            app_name => settings.display_name,
            logo_url => settings.logo_url,
            favicon_url => settings.favicon_url,
            title,
            identifier,
            language_name,
            highlight => syntax::can_highlight(&language, &content),
            line_count => content.lines().count(),
            is_public,
            hot_assets => hot_assets.is_some(),
            font_origin => &font_origin,
            theme => theme.as_name(),
            palette => syntax::palette(theme),
            content,
        },
    );

    let dev_source = font_origin.map(|origin| format!(" {origin}")).unwrap_or_default();
    Ok(page.with_header(
        "content-security-policy",
        format!(
            "default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self'; style-src 'self' 'unsafe-inline'{dev_source}; font-src 'self'{dev_source}; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        ),
    )
    .with_headers([
        ("cache-control", "no-store"),
        ("referrer-policy", "no-referrer"),
        ("x-content-type-options", "nosniff"),
        ("x-frame-options", "DENY"),
        ("x-robots-tag", "noindex"),
    ]))
}

pub async fn copy_script() -> Response {
    script_response(include_str!("../../../resources/js/snippet-copy.js"))
}

fn script_response(source: &'static str) -> Response {
    source.with_headers([
        ("content-type", "text/javascript; charset=utf-8"),
        ("cache-control", "no-cache"),
        ("x-content-type-options", "nosniff"),
    ])
}

pub async fn raw(auth: Auth<User>, Params(identifier): Params<String>) -> laravel::Result<Response> {
    let snippet = visible_snippet(&identifier, auth.id().await?).await?;

    Ok(snippet.content.with_headers([
        ("cache-control", "no-store"),
        ("content-type", "text/plain; charset=utf-8"),
        ("x-robots-tag", "noindex"),
    ]))
}

async fn visible_snippet(identifier: &str, viewer_id: Option<u64>) -> laravel::Result<Snippet> {
    let public = Snippet::is_public.eq(true);
    let visibility = match viewer_id {
        Some(user_id) => public | Snippet::user_id.eq(user_id),
        None => public,
    };

    Snippet::query()
        .filter(Snippet::identifier.eq(identifier) & visibility)
        .filter(User::active_owner(Snippet::user_id))
        .first_or_fail()
        .await
}

fn default_theme() -> EmbeddedThemeName {
    laravel::config()
        .section::<SnippetAppearance>()
        .theme
        .as_deref()
        .and_then(syntax::theme_named)
        .unwrap_or(syntax::DEFAULT_THEME)
}

async fn owned_snippet(id: u64, user_id: u64) -> laravel::Result<Snippet> {
    Snippet::query()
        .filter(Snippet::id.eq(id) & Snippet::user_id.eq(user_id))
        .first_or_fail()
        .await
}

impl SnippetResource {
    fn new(metadata: SnippetMetadata, content: Option<String>) -> Self {
        let preview_url = public_url::to(&format!("/s/{}", metadata.identifier));
        let url = metadata.is_public.then(|| preview_url.clone());
        let raw_url = metadata.is_public.then(|| format!("{preview_url}/raw"));

        Self {
            metadata,
            content,
            preview_url,
            url,
            raw_url,
        }
    }
}

impl From<Snippet> for SnippetResource {
    fn from(snippet: Snippet) -> Self {
        Self::new(
            SnippetMetadata {
                id: snippet.id,
                identifier: snippet.identifier,
                title: snippet.title,
                language: snippet.language,
                is_public: snippet.is_public,
                created_at: snippet.created_at,
                updated_at: snippet.updated_at,
            },
            Some(snippet.content),
        )
    }
}

fn normalize_language(language: &mut Sometimes<String>) {
    if let Sometimes::Present(language) = language
        && let Some(canonical) = syntax::canonical_language(language)
    {
        *language = canonical;
    }
}

struct SupportedLanguage;

impl ValidationRule for SupportedLanguage {
    async fn validate(&self, field: &Field<'_>) -> std::result::Result<(), RuleError> {
        let valid = field
            .value
            .and_then(|value| value.as_str())
            .and_then(syntax::canonical_language);
        valid
            .map(|_| ())
            .ok_or_else(|| field.reject("The :attribute field must be a supported syntax language."))
    }
}
