use laravel::auth::{Authenticatable, RememberToken};
use laravel::hash::PasswordHash;
use laravel::model::{Faker, IntoCreate, create, factory, model};
use laravel::time::Timestamp;

#[model]
#[derive(Authenticatable)]
pub struct User {
    pub id: u64,
    pub name: String,
    pub email: String,
    pub email_verified_at: Option<Timestamp>,
    #[serde(skip)]
    pub password: PasswordHash,
    #[serde(skip)]
    pub remember_token: Option<RememberToken>,
    #[default]
    pub is_admin: bool,
    #[default]
    #[serde(skip)]
    pub is_deleting: bool,
    #[serde(skip)]
    pub deletion_started_at: Option<Timestamp>,
    #[serde(skip)]
    pub deletion_retry_at: Option<Timestamp>,
    #[default]
    #[serde(skip)]
    pub deletion_attempts: u32,
    pub quota_bytes: Option<i64>,
    #[serde(skip)]
    pub passkey_user_handle: Option<String>,
    #[serde(skip)]
    pub last_signed_in_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl User {
    pub(crate) fn can_access() -> laravel::db::Condition {
        Self::is_deleting.eq(false)
    }

    pub(crate) async fn find_active(id: u64) -> laravel::Result<Option<Self>> {
        Self::query().filter(Self::can_access()).find(id).await
    }

    pub(crate) fn active_owner<M>(owner_id: laravel::model::Column<M, u64>) -> laravel::db::Condition {
        laravel::db::exists(
            Self::query()
                .filter(Self::id.eq(owner_id) & Self::can_access())
                .select_column(Self::id),
        )
    }
}

pub struct UserPolicy;

#[laravel::auth::policy]
impl UserPolicy {
    pub fn administer(actor: &User) -> bool {
        actor.is_admin
    }
}

#[factory(User)]
pub struct UserFactory;

impl UserFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<User> {
        create!(User {
            name: fake.name(),
            email: fake.unique().email(),
            email_verified_at: laravel::now(),
            password: "password",
        })
    }

    pub fn unverified(self) -> Self {
        self.state(|user, _| user.email_verified_at(None::<Timestamp>))
    }
}
