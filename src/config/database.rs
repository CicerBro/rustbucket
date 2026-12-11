use laravel::config::database::{ConnectionConfig, Database};
use laravel::config::{self, Env};

#[config::section]
fn database(env: &Env) -> Database {
    let mut database = Database {
        default: env.get("DB_CONNECTION").unwrap_or_else(|| "sqlite".to_owned()),
        ..Database::default()
    };

    database
        .add_connection(
            "sqlite",
            ConnectionConfig::new(
                "sqlite://storage/app/rustbucket.sqlite?mode=rwc&journal_mode=wal&synchronous=normal&busy_timeout=5000",
            ),
        )
        .apply_env(env);

    database
}
