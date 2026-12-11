use laravel::model::model;
use laravel::time::Timestamp;

#[model]
pub struct Snippet {
    pub id: u64,
    pub user_id: u64,
    pub identifier: String,
    pub title: String,
    pub content: String,
    #[default]
    pub language: String,
    #[default]
    pub is_public: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
