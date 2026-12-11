use laravel::console::{Console, command};
use laravel::hash::Password;
use laravel::model::create;
use laravel::validation::{DatabaseRules, Rule, Rules};
use serde_json::{Map, Value};

use crate::models::User;

/// Create a Rustbucket account using an interactive password prompt.
#[command("rustbucket:user:create")]
pub async fn create_user(
    /// Grant access to user administration.
    #[arg(long)]
    admin: bool,
    console: &mut Console,
) -> laravel::Result<()> {
    let name = console.ask("Name").required(true).await?;
    let email = console.ask("Email address").required(true).await?;
    let name = name.trim();
    let email = email.trim().to_lowercase();

    Rules::new()
        .field("name", [Rule::required(), Rule::max_length(255)])
        .field(
            "email",
            (
                Rule::required(),
                Rule::email(),
                Rule::max_length(254),
                Rule::unique(User::email),
            ),
        )
        .validate(&Map::from_iter([
            ("name".to_owned(), Value::from(name)),
            ("email".to_owned(), Value::from(email.as_str())),
        ]))
        .await?;

    let password = console
        .password("Password")
        .required(true)
        .validate(|password: &String| {
            if password.chars().count() < 12 || password.len() > 72 {
                return Err("Use at least 12 characters and at most 72 bytes.");
            }
            Ok(())
        })
        .await?;
    let confirmation = console.password("Confirm password").required(true).await?;
    if password != confirmation {
        return Err(laravel::abort_with(422, "Passwords do not match."));
    }

    create!(User {
        name,
        email,
        password: Password::from(password),
        is_admin: admin,
    })
    .await?;

    console.success("User created.");
    Ok(())
}
