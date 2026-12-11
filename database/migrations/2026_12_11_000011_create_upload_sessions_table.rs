use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("upload_sessions", |table| {
            table.id();
            table.foreign_id("user_id").constrained().cascade_on_delete();
            table.string("identifier").length(32).unique();
            table.string("name");
            table.string("mime_type").nullable();
            table.big_integer("size");
            table.boolean("is_public");
            table.timestamp("expires_at");
            table.timestamp("completed_at").nullable();
            table.timestamps();

            table.index(["user_id", "expires_at"]);
            table.index(["expires_at"]);
        })
        .await?;

    tx.schema()
        .create("upload_chunks", |table| {
            table.id();
            table.foreign_id("upload_session_id").constrained().cascade_on_delete();
            table.big_integer("chunk_index");
            table.string("digest").length(64);
            table.timestamps();

            table.unique(["upload_session_id", "chunk_index"]);
        })
        .await
}
