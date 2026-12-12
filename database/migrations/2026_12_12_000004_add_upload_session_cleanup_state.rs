use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("upload_sessions", |table| {
            table.boolean("staging_released").default(false);
            table.timestamp("prune_after").nullable();
        })
        .await?;

    tx.query("UPDATE upload_sessions SET staging_released = TRUE WHERE completed_at IS NOT NULL")
        .statement()
        .await?;
    Ok(())
}
