use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("passkeys", |table| {
            table.id();
            table.foreign_id("user_id").constrained().cascade_on_delete();
            table.string("name").length(100);
            table.string("credential_id_hash").length(64).unique();
            table.json("credential");
            table.big_integer("revision").default(0);
            table.timestamp("last_used_at").nullable();
            table.timestamps();
            table.index(["user_id", "id"]);
        })
        .await
}
