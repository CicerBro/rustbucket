use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    for (name, state) in [
        ("users", "is_deleting"),
        ("stored_files", "is_deleting"),
        ("quarantined_uploads", "is_rejecting"),
    ] {
        tx.schema()
            .alter(name, |table| {
                table.timestamp("deletion_started_at").nullable();
                table.timestamp("deletion_retry_at").nullable();
                table.integer("deletion_attempts").default(0);
                table.index([state, "deletion_retry_at", "id"]);
            })
            .await?;
    }

    Ok(())
}
