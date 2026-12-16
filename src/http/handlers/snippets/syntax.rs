use std::sync::LazyLock;

use serde::Serialize;
use syntect::easy::HighlightLines;
use syntect::highlighting::{Color, Theme};
use syntect::html::{IncludeBackground, append_highlighted_html_for_styled_line};
use syntect::parsing::{SyntaxReference, SyntaxSet};
use syntect::util::LinesWithEndings;
use tokio::sync::Semaphore;
use two_face::theme::{EmbeddedLazyThemeSet, EmbeddedThemeName};

static SYNTAXES: LazyLock<SyntaxSet> = LazyLock::new(two_face::syntax::extra_newlines);
static THEMES: LazyLock<EmbeddedLazyThemeSet> = LazyLock::new(two_face::theme::extra);
static HIGHLIGHT_SLOTS: Semaphore = Semaphore::const_new(2);

pub const DEFAULT_THEME: EmbeddedThemeName = EmbeddedThemeName::CatppuccinMacchiato;

#[derive(Serialize)]
pub struct Language {
    token: String,
    name: &'static str,
    extensions: &'static [String],
}

#[derive(Serialize)]
pub struct ThemePalette {
    foreground: String,
    background: String,
}

pub fn languages() -> &'static [Language] {
    static LANGUAGES: LazyLock<Vec<Language>> = LazyLock::new(|| {
        let mut languages: Vec<_> = SYNTAXES
            .syntaxes()
            .iter()
            .rev()
            .filter(|syntax| !syntax.hidden)
            .map(|syntax| Language {
                token: language_token(syntax),
                name: &syntax.name,
                extensions: &syntax.file_extensions,
            })
            .collect();
        languages.sort_by(|left, right| left.token.cmp(&right.token));
        languages.dedup_by(|left, right| left.token == right.token);

        languages
    });

    &LANGUAGES
}

pub fn canonical_language(language: &str) -> Option<String> {
    syntax_for(language).map(language_token)
}

pub fn language_name(language: &str) -> Option<&'static str> {
    syntax_for(language).map(|syntax| syntax.name.as_str())
}

pub fn theme_named(name: &str) -> Option<EmbeddedThemeName> {
    EmbeddedLazyThemeSet::theme_names()
        .iter()
        .copied()
        .find(|theme| theme.as_name() == name)
}

pub fn palette(name: EmbeddedThemeName) -> ThemePalette {
    let settings = &THEMES.get(name).settings;
    ThemePalette {
        foreground: theme_color(settings.foreground, "#d7dae0"),
        background: theme_color(settings.background, "#282c34"),
    }
}

pub fn can_highlight(language: &str, content: &str) -> bool {
    // Unusually long lines can monopolize the grammar's regex engine.
    language != "text" && content.lines().all(|line| line.len() <= 4096)
}

pub async fn highlight(language: &str, content: String, theme: EmbeddedThemeName) -> Option<String> {
    if !can_highlight(language, &content) {
        return None;
    }

    let syntax = syntax_for(language)?;
    let permit = HIGHLIGHT_SLOTS.try_acquire().ok()?;

    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        render(syntax, THEMES.get(theme), &content)
    })
    .await
    .ok()
    .flatten()
}

fn render(syntax: &SyntaxReference, theme: &Theme, content: &str) -> Option<String> {
    let mut highlighter = HighlightLines::new(syntax, theme);
    let mut markup = String::new();
    for line in LinesWithEndings::from(content) {
        let spans = highlighter.highlight_line(line, &SYNTAXES).ok()?;
        append_highlighted_html_for_styled_line(&spans, IncludeBackground::No, &mut markup).ok()?;
    }

    Some(markup)
}

fn theme_color(color: Option<Color>, fallback: &str) -> String {
    match color {
        Some(Color { r, g, b, a }) if a > 0 => format!("#{r:02x}{g:02x}{b:02x}"),
        _ => fallback.to_owned(),
    }
}

fn language_token(syntax: &SyntaxReference) -> String {
    if syntax.name == "Plain Text" {
        "text".to_owned()
    } else {
        syntax.name.to_ascii_lowercase()
    }
}

fn syntax_for(language: &str) -> Option<&'static SyntaxReference> {
    if language.eq_ignore_ascii_case("text") {
        return Some(SYNTAXES.find_syntax_plain_text());
    }

    let mut visible = SYNTAXES.syntaxes().iter().rev().filter(|syntax| !syntax.hidden);
    visible
        .clone()
        .find(|syntax| syntax.name.eq_ignore_ascii_case(language))
        .or_else(|| {
            visible.find(|syntax| {
                syntax
                    .file_extensions
                    .iter()
                    .any(|extension| extension.eq_ignore_ascii_case(language))
            })
        })
}
