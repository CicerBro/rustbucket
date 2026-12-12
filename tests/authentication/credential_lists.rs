use super::support::Queries;

use app::models::{ApiKey, User};
use laravel::model::create;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use laravel::time::Timestamp;
use passkey::authenticator::Authenticator;
use passkey::client::{Client, DefaultClientData};
use passkey::crypto::rust_crypto::RustCryptoBackend;
use passkey::types::Passkey;
use passkey::types::ctap2::Aaguid;

use super::{VerifiedUser, login, passkey_app};

#[laravel::test]
async fn key_history_is_bounded_and_stays_stable_when_keys_change(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let expires_at = Timestamp::from(laravel::now() - 1.days());
    let mut ids = Vec::new();
    for (number, user_id) in (0..27).map(|number| (number, owner.id)).chain([(27, other.id)]) {
        let key = create!(ApiKey {
            user_id,
            name: format!("Key {number}"),
            token_hash: ApiKey::hash_token(&format!("test-key-{number}")),
            expires_at,
        })
        .await?;
        if user_id == owner.id {
            ids.push(key.id);
        }
    }

    let path = "/user/api-keys";
    let queries = Queries::listen();
    let legacy = app.get(path).acting_as(&owner).await;
    legacy.assert_ok().assert_header("cache-control", "no-store");
    let legacy = legacy.json();
    assert_eq!(legacy.as_array().unwrap().len(), ids.len());
    assert_eq!(legacy[0]["id"], ids[26]);
    assert_eq!(legacy[0]["user_id"], owner.id);
    assert!(legacy[0].get("token_hash").is_none());

    let first = app
        .get(format!("{path}?paginated=1"))
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_header("cache-control", "no-store")
        .assert_json_count_at("data", 25)
        .assert_json_missing_path("data.0.token_hash")
        .assert_json_path("data.0.id", ids[26])
        .assert_json_path("data.24.id", ids[2])
        .json();
    let cursor = first["next_cursor"].as_str().expect("another page is available");
    assert!(first["next_page_url"].as_str().unwrap().contains("paginated=1"));

    app.delete(format!("{path}/{}", ids[26]))
        .acting_as(&owner)
        .await
        .assert_no_content();
    app.get(format!("{path}?paginated=1&cursor={cursor}"))
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_count_at("data", 2)
        .assert_json_path("data.0.id", ids[1])
        .assert_json_path("data.1.id", ids[0])
        .assert_json_path("next_cursor", json!(null));

    let queries: Vec<_> = queries
        .take()
        .into_iter()
        .filter(|sql| sql.starts_with("select") && sql.contains("from api_keys "))
        .collect();
    assert_eq!(queries.len(), 3, "{queries:?}");
    assert!(
        queries
            .iter()
            .all(|sql| !sql.contains('*') && !sql.contains("token_hash")),
        "{queries:?}"
    );
    assert!(queries[1..].iter().all(|sql| sql.contains("limit 26")), "{queries:?}");
    Ok(())
}

#[laravel::test(app = passkey_app)]
async fn passkey_listing_projects_metadata_and_registration_excludes_every_owned_credential(
    app: Application,
) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let owner_session = login(&app, &owner).await;
    let other_session = login(&app, &other).await;
    let (_, first_credential) = register_passkey(&app, &owner_session, "Laptop").await?;
    let (second_id, second_credential) = register_passkey(&app, &owner_session, "Phone").await?;
    register_passkey(&app, &other_session, "Unrelated").await?;

    let queries = Queries::listen();
    app.get("/user/passkeys")
        .with_cookies_from(&owner_session)
        .await
        .assert_ok()
        .assert_header("cache-control", "no-store")
        .assert_json_path("0.id", second_id)
        .assert_json_path("0.user_id", owner.id)
        .assert_json_path("0.last_used_at", json!(null))
        .assert_json_missing_path("0.credential")
        .assert_json_missing_path("0.credential_id_hash")
        .assert_json_missing_path("0.revision");

    let options = app
        .post("/user/passkeys/options")
        .with_cookies_from(&owner_session)
        .json(json!({}))
        .await
        .assert_ok()
        .assert_json_count_at("publicKey.excludeCredentials", 2)
        .json();
    let exclusions = options["publicKey"]["excludeCredentials"].as_array().unwrap();
    for id in [first_credential, second_credential] {
        assert!(exclusions.iter().any(|entry| entry["id"] == id));
    }

    let queries: Vec<_> = queries
        .take()
        .into_iter()
        .filter(|sql| sql.starts_with("select") && sql.contains("from passkeys "))
        .collect();
    assert_eq!(queries.len(), 2, "{queries:?}");
    assert!(
        !queries[0].contains('*') && !queries[0].contains("credential"),
        "{queries:?}"
    );
    let selection = queries[1].split_once(" from ").unwrap().0;
    assert!(
        selection.ends_with("credential") && !selection.contains(','),
        "{queries:?}"
    );
    Ok(())
}

async fn register_passkey(app: &Application, session: &TestResponse, name: &str) -> laravel::Result<(u64, String)> {
    let registration = app
        .post("/user/passkeys/options")
        .with_cookies_from(session)
        .json(json!({}))
        .await;
    registration.assert_ok();

    let origin = url::Url::parse("https://vault.example.com").unwrap();
    let authenticator = Authenticator::new(Aaguid::new_empty(), None::<Passkey>, VerifiedUser, RustCryptoBackend);
    let credential = Client::new(authenticator)
        .register(&origin, serde_json::from_value(registration.json())?, DefaultClientData)
        .await
        .expect("virtual authenticator created a passkey");
    let credential_id = credential.id.clone();

    let registered = app
        .post("/user/passkeys")
        .with_cookies_from(&registration)
        .json(json!({ "name": name, "credential": credential }))
        .await
        .assert_created()
        .json();
    Ok((registered["id"].as_u64().unwrap(), credential_id))
}
