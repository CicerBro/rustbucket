use laravel::prelude::*;

use crate::actions::upload_requests;
use crate::models::User;

#[laravel::input]
#[validate(authenticated)]
pub struct Activation {
    #[validate(required, min_value(1), max_value(36500))]
    lifetime_days: u32,
}

pub async fn store(
    Authenticated(owner): Authenticated<User>,
    Params(id): Params<u64>,
    Valid(input): Valid<Activation>,
) -> laravel::Result<Redirect> {
    upload_requests::reactivate(&owner, id, input.lifetime_days).await?;
    Ok(Redirect::to("/dashboard/upload-requests"))
}
