use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("upload_sessions", |table| {
            // Retain a removed folder's ID so completion can reject the stale destination.
            table.big_integer("folder_id").nullable();
        })
        .await
}
