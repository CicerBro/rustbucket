use laravel::queue::{Queueable, job};

use crate::actions::account_deletion;

#[derive(Queueable)]
pub struct DeleteAccount {
    pub user_id: u64,
}

#[job(name = "users.delete", tries = 1, timeout = 45.seconds())]
impl DeleteAccount {
    pub async fn handle(self) -> laravel::Result<()> {
        account_deletion::work(self.user_id).await
    }
}

impl DeleteAccount {
    pub(crate) async fn enqueue(user_id: u64) -> laravel::Result<()> {
        Self { user_id }.dispatch().on_connection("database").await?;
        Ok(())
    }
}
