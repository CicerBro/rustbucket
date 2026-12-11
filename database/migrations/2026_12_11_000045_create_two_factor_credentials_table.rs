use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("two_factor_credentials", |table| {
            table.id();
            table.foreign_id("user_id").unique().constrained().cascade_on_delete();
            table.text("secret");
            table.json("recovery_hashes");
            table.timestamp("expires_at").nullable();
            table.timestamp("confirmed_at").nullable();
            table.big_integer("last_used_step").nullable();
            table.timestamps();
        })
        .await
}
