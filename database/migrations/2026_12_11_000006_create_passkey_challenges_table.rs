use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("passkey_challenges", |table| {
            table.id();
            table.foreign_id("user_id").nullable().constrained().cascade_on_delete();
            table.string("session_hash").length(64).index();
            table.string("purpose").length(16);
            table.json("state");
            table.timestamp("expires_at").index();
            table.timestamps();
        })
        .await
}
