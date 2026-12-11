use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("short_links", |table| {
            table.id();
            table.foreign_id("user_id").constrained().cascade_on_delete();
            table.string("identifier").length(64).unique();
            table.text("destination");
            table.timestamp("expires_at").nullable();
            table.timestamps();

            table.index(["user_id", "id"]);
        })
        .await
}
