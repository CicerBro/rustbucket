use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("stored_files", |table| {
            table.id();
            table.foreign_id("user_id").constrained().restrict_on_delete();
            table.string("identifier").length(32).unique();
            table.string("storage_key").length(32).unique();
            table.string("name");
            table.string("mime_type");
            table.big_integer("size");
            table.boolean("is_public");
            table.boolean("is_deleting").default(false);
            table.timestamps();

            table.index(["user_id", "is_deleting", "id"]);
        })
        .await
}
