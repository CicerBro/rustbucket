use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("users", |table| {
            table.boolean("is_admin").default(false);
            table.string("passkey_user_handle").nullable();
            table.unique(["passkey_user_handle"]);
        })
        .await
}
