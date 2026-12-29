use alloy_primitives::{B256, eip191_hash_message};
use collaboration::{
    Action, Address, Challenge, Error, Grant, MIGRATOR, Outcome, Role, Signature, Status, Store,
    Uuid,
};
use secp256k1::{Message, Secp256k1, SecretKey};
use sqlx::PgPool;

const AUDIENCE: &str = "test.synthamint.local";

async fn isolated_db() -> (String, PgPool, Store) {
    let url =
        std::env::var("SYNTHA_TEST_DATABASE_URL").expect("use a disposable PostgreSQL database");
    let pool = PgPool::connect(&url).await.unwrap();
    MIGRATOR.run(&pool).await.unwrap();
    let store = Store::connect(&url, AUDIENCE.into()).await.unwrap();
    (url, pool, store)
}

fn test_key(n: u8) -> SecretKey {
    SecretKey::from_byte_array([n; 32]).unwrap()
}

fn wallet(n: u8) -> Address {
    Address::from_secp256k1_secret_key(&test_key(n))
}

fn sign(challenge: &Challenge, n: u8) -> Signature {
    let message = Message::from_digest(eip191_hash_message(&challenge.message).0);
    Secp256k1::new()
        .sign_ecdsa_recoverable(message, &test_key(n))
        .into()
}

async fn seat(store: &Store, n: u8, id: Option<Uuid>) -> Result<Grant, Error> {
    let challenge = store.challenge(wallet(n), id).await?;
    store.enter(challenge.id, sign(&challenge, n)).await
}

fn prompt(s: &str) -> Action {
    Action::Prompt { prompt: s.into() }
}
fn vote(approved: bool) -> Action {
    Action::Approval { approved }
}

#[tokio::test]
#[ignore = "requires isolated PostgreSQL"]
async fn challenge_binds_wallet_audience_and_nonce() {
    let (url, pool, store) = isolated_db().await;
    let c = store.challenge(wallet(1), None).await.unwrap();
    let wrong = Store::connect(&url, "other.test".into()).await.unwrap();
    assert!(matches!(
        wrong.enter(c.id, sign(&c, 1)).await,
        Err(Error::Unauthorized)
    ));
    assert!(matches!(
        store.enter(c.id, sign(&c, 2)).await,
        Err(Error::Unauthorized)
    ));
    let sig = sign(&c, 1);
    let grant = store.enter(c.id, sig).await.unwrap();
    assert!(matches!(
        store.enter(c.id, sig).await,
        Err(Error::Unauthorized)
    ));
    assert!(matches!(
        seat(&store, 1, Some(grant.session.id)).await,
        Err(Error::Conflict)
    ));
    let c = store.challenge(wallet(1), None).await.unwrap();
    sqlx::query("UPDATE synthamint_challenges SET expires_at=now() WHERE id=$1")
        .bind(c.id)
        .execute(&pool)
        .await
        .unwrap();
    assert!(matches!(
        store.enter(c.id, sign(&c, 1)).await,
        Err(Error::Unauthorized)
    ));
}

#[tokio::test]
#[ignore = "requires isolated PostgreSQL"]
async fn guest_race_revision_lock_and_restart() {
    let (url, _pool, store) = isolated_db().await;
    let other = Store::connect(&url, AUDIENCE.into()).await.unwrap();
    let host = seat(&store, 1, None).await.unwrap();
    let id = host.session.id;
    let (left, right) = tokio::join!(seat(&store, 2, Some(id)), seat(&other, 3, Some(id)));
    let guest = match (left, right) {
        (Ok(winner), Err(Error::Conflict)) | (Err(Error::Conflict), Ok(winner)) => winner,
        _ => panic!("exactly one guest must win"),
    };
    assert_eq!(guest.role, Role::Guest);
    assert_eq!(guest.session.revision, 1);
    let unrelated = seat(&other, 4, None).await.unwrap();
    assert!(matches!(
        store.resume(id, unrelated.token).await,
        Err(Error::Unauthorized)
    ));
    assert!(matches!(
        store.act(id, unrelated.token, 1, prompt("no")).await,
        Err(Error::Unauthorized)
    ));
    let (a, b) = tokio::join!(
        store.act(id, guest.token, 1, prompt("guest")),
        other.act(id, host.token, 1, prompt("host"))
    );
    let current = match (a, b) {
        (Ok(s), Err(Error::Conflict)) => {
            assert_eq!(s.guest_prompt, "guest");
            s
        }
        (Err(Error::Conflict), Ok(s)) => {
            assert_eq!(s.host_prompt, "host");
            s
        }
        _ => panic!("a concurrent write must see the new revision"),
    };
    assert_eq!(current.revision, 2);
    drop(store);
    drop(other);
    let reopened = Store::connect(&url, AUDIENCE.into()).await.unwrap();
    let (snapshot, role) = reopened.resume(id, host.token).await.unwrap();
    assert_eq!(snapshot, current);
    assert_eq!(role, Role::Host);
    assert_eq!(
        reopened.resume(id, guest.token).await.unwrap().1,
        Role::Guest
    );
}

#[tokio::test]
#[ignore = "requires isolated PostgreSQL"]
async fn approval_rejection_worker_fencing_and_expiry() {
    let (_, pool, store) = isolated_db().await;
    let host = seat(&store, 1, None).await.unwrap();
    let id = host.session.id;
    let guest = seat(&store, 2, Some(id)).await.unwrap();
    let h = host.token;
    let g = guest.token;
    assert!(matches!(
        store.act(id, h, 1, vote(true)).await,
        Err(Error::Conflict)
    ));
    store.act(id, h, 1, prompt("waves")).await.unwrap();
    store.act(id, g, 2, prompt("blue")).await.unwrap();
    store.act(id, h, 3, Action::Generate).await.unwrap();
    let image = || Outcome::ImageReady(Uuid::new_v4());
    store.record(id, 4, image()).await.unwrap();
    store.act(id, g, 5, vote(true)).await.unwrap();
    assert!(matches!(
        store.act(id, g, 6, vote(true)).await,
        Err(Error::Conflict)
    ));
    let reset = store.act(id, h, 6, vote(false)).await.unwrap();
    assert_eq!(reset.status, Status::Prompting);
    assert!(!reset.host_approved && !reset.guest_approved && reset.image_id.is_none());
    store.act(id, h, 7, Action::Generate).await.unwrap();
    assert!(matches!(
        store.record(id, 4, image()).await,
        Err(Error::Conflict)
    ));
    store.record(id, 8, image()).await.unwrap();
    store.act(id, h, 9, vote(true)).await.unwrap();
    let mint = store.act(id, g, 10, vote(true)).await.unwrap();
    assert_eq!(mint.status, Status::Minting);
    let done = store
        .record(id, 11, Outcome::MintConfirmed(B256::repeat_byte(7)))
        .await
        .unwrap();
    assert_eq!(done.status, Status::Completed);
    assert!(matches!(
        store.act(id, g, 12, prompt("late")).await,
        Err(Error::Conflict)
    ));
    let short: bool = sqlx::query_scalar(
        "SELECT expires_at BETWEEN now() AND now() + interval '5 minutes'
         FROM synthamint_sessions WHERE id = $1",
    )
    .bind(id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(short);
    sqlx::query("UPDATE synthamint_sessions SET expires_at=now() WHERE id=$1")
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
    assert!(matches!(
        store.resume(id, h).await,
        Err(Error::Unauthorized)
    ));
    assert!(matches!(
        store.act(id, g, 12, vote(false)).await,
        Err(Error::Unauthorized)
    ));
    store.prune().await.unwrap();
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM synthamint_sessions WHERE id=$1")
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(count, 0);
}
