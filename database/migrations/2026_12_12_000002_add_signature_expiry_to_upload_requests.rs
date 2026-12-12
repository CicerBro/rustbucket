use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("upload_requests", |table| {
            table.timestamp("signed_expires_at").nullable();
        })
        .await
}
