use laravel::config::Section;

#[derive(Clone, Section)]
pub struct Site {
    #[env("RUSTBUCKET_REPOSITORY_URL")]
    pub repository_url: Option<String>,
}
