use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("stored_files", |table| {
            table.index(["user_id", "is_deleting", "created_at", "id"]);
        })
        .await
}
