use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("snippets", |table| {
            table.id();
            table.foreign_id("user_id").constrained().cascade_on_delete();
            table.string("identifier").length(24).unique();
            table.string("title");
            table.long_text("content");
            table.string("language").default("text");
            table.boolean("is_public").default(false);
            table.timestamps();
            table.index(["user_id", "id"]);
        })
        .await
}
