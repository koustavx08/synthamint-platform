use collaboration::MIGRATOR;
use sqlx::PgPool;

#[tokio::main]
async fn main() -> Result<(), &'static str> {
    let url = std::env::var("SYNTHA_COLLAB_DATABASE_URL")
        .map_err(|_| "Set SYNTHA_COLLAB_DATABASE_URL to the target database")?;
    let pool = PgPool::connect(&url)
        .await
        .map_err(|_| "Could not connect to collaboration database")?;
    MIGRATOR
        .run(&pool)
        .await
        .map_err(|_| "Collaboration migration failed")?;
    println!("Collaboration migrations applied");
    Ok(())
}
