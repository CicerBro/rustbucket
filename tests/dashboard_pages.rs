mod support;
use support::Queries;

use app::models::{ShortLink, Snippet, StoredFile, User};
use laravel::db;
use laravel::model::{create, update};
use laravel::testing::prelude::*;
use laravel::time::Timestamp;

#[laravel::test]
async fn protected_pages_redirect_guests_and_separate_user_and_admin_access(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;
    let login_url = laravel::url::to("/login");

    for path in [
        "/dashboard",
        "/dashboard/library",
        "/dashboard/files",
        "/dashboard/gallery",
        "/dashboard/folders",
        "/dashboard/snippets",
        "/dashboard/short-links",
        "/settings",
        "/admin",
        "/admin/settings",
        "/admin/users",
        "/admin/quarantine",
    ] {
        app.get(path).await.assert_redirect_to(&login_url);
    }
    for path in ["/admin", "/admin/settings", "/admin/users", "/admin/quarantine"] {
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
async fn overview_shows_only_the_ten_newest_available_files_owned_by_the_user(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;
    let other = User::factory().create().await?;
    let start = laravel::now();
    app.travel_to(start.clone());
    let mut ids = Vec::new();
    for number in 0..166 {
        if number == 150 {
            app.travel(1.minutes());
        } else if number == 165 {
            app.travel_to(start.clone());
        }
        let file = create!(StoredFile {
            user_id: if number < 150 && number % 2 == 0 || number == 164 {
                other.id
            } else {
                user.id
            },
            identifier: format!("recent-{number}"),
            storage_key: format!("recent-key-{number}"),
            name: format!("file-{number}.txt"),
            mime_type: "text/plain",
            size: 12_u64,
            is_public: false,
            is_deleting: number == 163,
        })
        .await?;
        if (153..=162).contains(&number) {
            ids.push(file.id);
        }
    }

    let queries = Queries::listen();
    ids.reverse();
    app.get("/dashboard")
        .acting_as(&user)
        .await
        .assert_ok()
        .assert_inertia()
        .has_count("recent_files", 10)
        .equals("stats.pending_deletions", 1)
        .satisfies("recent_files", |files: Vec<serde_json::Value>| {
            files.iter().filter_map(|file| file["id"].as_u64()).eq(ids)
        });

    let queries = queries.take();
    let sql = queries
        .iter()
        .find(|query| query.contains("from stored_files ") && query.contains("order by"))
        .unwrap_or_else(|| panic!("No recent files query in {queries:?}"));
    let plan = db::default_connection()?
        .query(db::AssertSqlSafe(format!("EXPLAIN QUERY PLAN {sql}")))
        .bind(user.id)
        .bind(false)
        .select_as::<QueryPlan>()
        .await?;
    assert!(
        plan.iter().any(|step| step
            .detail
            .contains("stored_files_user_id_is_deleting_created_at_id_index")),
        "{plan:?}"
    );
    assert!(plan.iter().all(|step| !step.detail.contains("TEMP B-TREE")), "{plan:?}");

    Ok(())
}

#[derive(Debug, db::FromRow)]
struct QueryPlan {
    detail: String,
}

#[laravel::test]
async fn each_collection_has_a_workspace_page_and_legacy_links_still_resolve(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;

    for collection in ["snippets", "short-links"] {
        app.get(format!("/dashboard/{collection}"))
            .acting_as(&user)
            .await
            .assert_ok()
            .assert_inertia()
            .component("Library")
            .equals("collection", collection);
    }

    app.get("/dashboard/library?tab=snippets")
        .acting_as(&user)
        .await
        .assert_redirect_to(laravel::url::to("/dashboard/snippets"));
    app.get("/dashboard/library?tab=files")
        .acting_as(&user)
        .await
        .assert_redirect_to(laravel::url::to("/dashboard/files"));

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
            json!({ "storage_bytes": 24, "files": 1, "pending_deletions": 0, "snippets": 1, "short_links": 0 }),
        )
        .equals("quota_bytes", 2048);
    app.get("/admin")
        .acting_as(&admin)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Admin/Overview")
        .has_count("recent_sign_ins", 0)
        .equals(
            "stats",
            json!({
                "storage_bytes": 1024, "files": 2, "pending_deletions": 0, "snippets": 1, "short_links": 1, "users": 2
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
    app.get("/admin/users")
        .acting_as(&admin)
        .header("Accept", "text/html")
        .await
        .assert_ok()
        .assert_inertia()
        .component("Admin/Users");

    Ok(())
}

#[laravel::test]
async fn admin_overview_lists_the_ten_most_recent_users_to_sign_in(app: Application) -> laravel::Result<()> {
    let mut admin = User::factory().create().await?;
    update!(admin { is_admin: true }).await?;
    let mut signed_in_ids = Vec::new();
    for _ in 0..12 {
        let mut user = User::factory().create().await?;
        update!(user {
            last_signed_in_at: Some(Timestamp::from(laravel::now()))
        })
        .await?;
        signed_in_ids.push(user.id);
        app.travel(1.seconds());
    }

    let oldest_user = User::find_or_fail(signed_in_ids[0]).await?;
    app.post("/login")
        .json(json!({ "email": oldest_user.email, "password": "password" }))
        .await
        .assert_ok();

    let expected_ids = std::iter::once(oldest_user.id).chain(signed_in_ids.into_iter().skip(1).rev().take(9));
    app.get("/admin")
        .acting_as(&admin)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Admin/Overview")
        .has_count("recent_sign_ins", 10)
        .satisfies("recent_sign_ins", |users: Vec<serde_json::Value>| {
            users.iter().filter_map(|user| user["id"].as_u64()).eq(expected_ids)
        });

    Ok(())
}
