use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("upload_requests", |table| {
            table.id();
            table.foreign_id("user_id").constrained().cascade_on_delete();
            table.string("token").length(40).unique();
            table.timestamp("expires_at");
            table.timestamp("revoked_at").nullable();
            table.big_integer("max_files").nullable();
            table.big_integer("max_bytes").nullable();
            table.big_integer("received_files").default(0);
            table.big_integer("received_bytes").default(0);
            table.timestamps();
            table.index(["user_id", "id"]);
        })
        .await?;

    tx.schema()
        .alter("upload_sessions", |table| {
            table.foreign_id("upload_request_id").nullable().constrained().cascade_on_delete();
            table.index(["upload_request_id", "expires_at"]);
        })
        .await?;

    tx.schema()
        .alter("quarantined_uploads", |table| {
            table.foreign_id("user_id").nullable().constrained().cascade_on_delete();
            table.index(["user_id", "id"]);
        })
        .await
}
