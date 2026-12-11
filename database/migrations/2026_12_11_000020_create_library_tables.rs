use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("folders", |table| {
            table.id();
            table.foreign_id("user_id").constrained().cascade_on_delete();
            table.string("name");
            table.string("share_token").length(40).nullable().unique();
            table.timestamps();
            table.index(["user_id", "name", "id"]);
        })
        .await?;

    tx.schema()
        .create("tags", |table| {
            table.id();
            table.foreign_id("user_id").constrained().cascade_on_delete();
            table.string("name");
            table.timestamps();
            table.unique(["user_id", "name"]);
        })
        .await?;

    tx.schema()
        .create("folder_file", |table| {
            table.foreign_id("folder_id").constrained().cascade_on_delete();
            table
                .foreign_id("file_id")
                .references("stored_files")
                .cascade_on_delete();
            table.unique(["folder_id", "file_id"]);
            table.index(["file_id", "folder_id"]);
        })
        .await?;

    tx.schema()
        .create("file_tag", |table| {
            table.foreign_id("tag_id").constrained().cascade_on_delete();
            table
                .foreign_id("file_id")
                .references("stored_files")
                .cascade_on_delete();
            table.unique(["tag_id", "file_id"]);
            table.index(["file_id", "tag_id"]);
        })
        .await
}
