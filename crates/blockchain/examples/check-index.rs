use blockchain::{Fuji, index};
#[tokio::main]
async fn main() {
    let db = sqlx::PgPool::connect(
        &std::env::var("SYNTHA_TEST_DATABASE_URL").expect("isolated test database"),
    )
    .await
    .unwrap();
    collaboration::MIGRATOR.run(&db).await.unwrap();
    let rpc = Fuji::new().unwrap();
    let ready = rpc.sync(&db).await.unwrap();
    println!(
        "caught up: {ready}, valid URIs: {}",
        index::gallery(&db).await.unwrap()
    );
}
