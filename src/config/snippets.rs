use laravel::config::Section;

#[derive(Clone, Section)]
pub struct SnippetAppearance {
    #[env("RUSTBUCKET_SNIPPET_THEME")]
    pub theme: Option<String>,
}
