use app::models::{ShortLink, Snippet, StoredFile, User};
use laravel::model::{create, update};
use laravel::testing::prelude::*;

#[laravel::test]
async fn protected_pages_redirect_guests_and_separate_user_and_admin_access(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;
    let login_url = laravel::url::to("/login");

    for path in [
        "/dashboard",
        "/dashboard/library",
        "/settings",
        "/admin",
        "/admin/settings",
    ] {
        app.get(path).await.assert_redirect_to(&login_url);
    }
    for path in ["/admin", "/admin/settings"] {
        app.get(path).acting_as(&user).await.assert_forbidden();
    }

    app.get("/login")
        .acting_as(&user)
        .await
        .assert_redirect_to(laravel::url::to("/dashboard"));
    app.get("/settings")
        .acting_as(&user)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Settings")
        .equals(
            "auth.user",
            json!({ "id": user.id, "name": user.name, "email": user.email, "is_admin": false }),
        );

    Ok(())
}

#[laravel::test]
async fn an_inertia_login_returns_to_the_requested_page(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;
    let before_login = app.get("/settings").await;

    app.post("/login")
        .with_cookies_from(&before_login)
        .header("X-Inertia", "true")
        .form([("email", user.email.as_str()), ("password", "password")])
        .await
        .assert_redirect_to(laravel::url::to("/settings"))
        .assert_authenticated_as(&user);

    Ok(())
}

#[laravel::test]
async fn dashboards_report_personal_and_instance_totals(app: Application) -> laravel::Result<()> {
    let mut admin = User::factory().create().await?;
    update!(admin { is_admin: true }).await?;
    let mut user = User::factory().create().await?;
    update!(user {
        quota_bytes: Some(2048_i64)
    })
    .await?;

    for (owner, size) in [(&admin, 1000_u64), (&user, 24)] {
        create!(StoredFile {
            user_id: owner.id,
            identifier: format!("file-{}", owner.id),
            storage_key: format!("key-{}", owner.id),
            name: "sample.txt",
            mime_type: "text/plain",
            size,
            is_public: false,
        })
        .await?;
    }
    create!(Snippet {
        user_id: user.id,
        identifier: "snippet-id",
        title: "Example",
        content: "sample",
    })
    .await?;
    create!(ShortLink {
        user_id: admin.id,
        identifier: "test-link",
        destination: "https://example.com/",
        expires_at: None::<laravel::time::Timestamp>,
    })
    .await?;

    app.get("/dashboard")
        .acting_as(&user)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Dashboard")
        .equals(
            "stats",
            json!({ "storage_bytes": 24, "files": 1, "snippets": 1, "short_links": 0 }),
        )
        .equals("quota_bytes", 2048);
    app.get("/admin")
        .acting_as(&admin)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Admin/Overview")
        .equals(
            "stats",
            json!({
                "storage_bytes": 1024, "files": 2, "snippets": 1, "short_links": 1, "users": 2
            }),
        );
    app.get("/admin/settings")
        .acting_as(&admin)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Admin/Settings")
        .equals("storage_driver", "local")
        .equals("database_driver", "sqlite");

    Ok(())
}
