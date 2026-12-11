use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("instance_settings", |table| {
            table.id();
            table.string("display_name").length(80).nullable();
            table.boolean("registration_open").default(false);
            table.boolean("guest_uploads_enabled").default(false);
            table.big_integer("default_quota_bytes").nullable();
            table.boolean("quota_overridden").default(false);
            table.boolean("thumbnails_enabled").default(true);
            table.boolean("folder_zip_enabled").default(false);
            table.timestamps();
        })
        .await?;

    tx.query("INSERT INTO instance_settings (id, created_at, updated_at) VALUES (1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)")
        .statement()
        .await?;

    tx.schema()
        .create("instance_brand_images", |table| {
            table.id();
            table.string("asset").length(16).unique();
            table.string("version").length(64);
            table.binary("contents");
            table.timestamps();
        })
        .await
}
