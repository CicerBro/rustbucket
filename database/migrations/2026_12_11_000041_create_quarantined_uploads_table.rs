use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("quarantined_uploads", |table| {
            table.id();
            table.string("storage_key").length(32).unique();
            table.string("name");
            table.string("mime_type");
            table.big_integer("size");
            table.boolean("is_rejecting").default(false);
            table.timestamps();
        })
        .await
}
