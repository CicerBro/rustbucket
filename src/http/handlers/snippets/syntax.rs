use std::sync::LazyLock;

use serde::Serialize;
use syntect::easy::HighlightLines;
use syntect::highlighting::ThemeSet;
use syntect::html::{IncludeBackground, append_highlighted_html_for_styled_line};
use syntect::parsing::{SyntaxReference, SyntaxSet};
use syntect::util::LinesWithEndings;
use tokio::sync::Semaphore;

static SYNTAXES: LazyLock<SyntaxSet> = LazyLock::new(two_face::syntax::extra_newlines);
static THEMES: LazyLock<ThemeSet> = LazyLock::new(ThemeSet::load_defaults);
static HIGHLIGHT_SLOTS: Semaphore = Semaphore::const_new(2);

#[derive(Serialize)]
pub struct Language {
    token: String,
    name: &'static str,
    extensions: &'static [String],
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

pub async fn highlight(language: &str, content: &str) -> Option<String> {
    // Unusually long lines can monopolize the grammar's regex engine.
    if language == "text" || content.lines().any(|line| line.len() > 4096) {
        return None;
    }

    let syntax = syntax_for(language)?;
    let permit = HIGHLIGHT_SLOTS.try_acquire().ok()?;
    let content = content.to_owned();

    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        let mut highlighter = HighlightLines::new(syntax, &THEMES.themes["base16-ocean.dark"]);
        let mut markup = String::new();
        for line in LinesWithEndings::from(&content) {
            let spans = highlighter.highlight_line(line, &SYNTAXES).ok()?;
            append_highlighted_html_for_styled_line(&spans, IncludeBackground::No, &mut markup).ok()?;
        }
        Some(markup)
    })
    .await
    .ok()
    .flatten()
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
