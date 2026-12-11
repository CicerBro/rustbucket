use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("users", |table| {
            table.timestamp("last_signed_in_at").nullable();
            table.index(["last_signed_in_at", "id"]);
        })
        .await
}
