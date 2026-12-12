use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("pending_vault_writes", |table| {
            table.id();
            table.string("storage_key").length(32).unique();
            table.big_integer("guest_size").nullable();
            table.boolean("reclaiming").default(false);
            table.timestamps();
            table.index(["updated_at", "id"]);
        })
        .await
}
