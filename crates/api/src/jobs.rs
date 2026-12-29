use ai::{Failure, Provider, Request};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, State},
    http::{HeaderMap, StatusCode, header},
    routing::{get, post},
};
use collaboration::{Outcome, Session, Store, Uuid};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sqlx::{PgPool, types::Json as Db};
use std::{env, io};

type Code = StatusCode;

#[derive(Clone)]
pub(crate) struct Gateway(String);
impl Gateway {
    pub(crate) fn load() -> io::Result<Self> {
        env::var("SYNTHA_GATEWAY_TOKEN")
            .ok()
            .filter(|v| ai::valid_secret(v) && v.len() >= 32)
            .map(Self)
            .ok_or_else(|| {
                io::Error::other("Set a random SYNTHA_GATEWAY_TOKEN of at least 32 characters")
            })
    }
    pub(crate) fn check(&self, h: &HeaderMap) -> Result<(), Code> {
        if !h
            .get("x-syntha-gateway")
            .is_some_and(|v| Sha256::digest(v.as_bytes()) == Sha256::digest(self.0.as_bytes()))
        {
            return Err(Code::FORBIDDEN);
        }
        Ok(())
    }
}

#[derive(Clone)]
pub(crate) struct Jobs {
    provider: Provider,
    pool: PgPool,
    pub gateway: Gateway,
}
#[derive(Clone, Copy)]
pub enum Owner {
    Session(Uuid),
    Personal(Uuid),
}
fn digest(owner: Owner) -> Vec<u8> {
    let (tag, id) = match owner {
        Owner::Personal(id) => (0u8, id),
        Owner::Session(id) => (1, id),
    };
    Sha256::new()
        .chain_update([tag])
        .chain_update(id.as_bytes())
        .finalize()
        .to_vec()
}
fn unavailable(_: sqlx::Error) -> Code {
    Code::SERVICE_UNAVAILABLE
}
fn owner(h: &HeaderMap) -> Result<Uuid, Code> {
    h.get("x-result-key")
        .and_then(|v| v.to_str().ok()?.parse().ok())
        .ok_or(Code::UNAUTHORIZED)
}
pub(crate) fn configure(router: Router, store: &Store) -> io::Result<(Router, Option<Jobs>)> {
    let provider = match (
        env::var_os("SYNTHA_OPENAI_KEY"),
        env::var_os("SYNTHA_CF_ACCOUNT_ID"),
        env::var_os("SYNTHA_CF_AI_TOKEN"),
    ) {
        (None, None, None) => return Ok((router, None)),
        (Some(key), None, None) => Provider::new(key.into_string().unwrap_or_default()),
        (None, Some(account), Some(token)) => Provider::cloudflare(
            account.into_string().unwrap_or_default(),
            token.into_string().unwrap_or_default(),
        ),
        _ => {
            return Err(io::Error::other(
                "Configure only one AI provider and supply all its credentials",
            ));
        }
    };
    let jobs = Jobs {
        provider: provider.map_err(|_| io::Error::other("Invalid AI configuration"))?,
        pool: store.pool().clone(),
        gateway: Gateway::load()?,
    };
    let routes = Router::new()
        .route("/api/v1/ai", post(generate))
        .route("/api/v1/ai/{id}", get(retrieve))
        .layer(DefaultBodyLimit::max(32768))
        .with_state(jobs.clone());
    Ok((router.merge(routes), Some(jobs)))
}

impl Jobs {
    async fn run(&self, owner: Owner, input: Request) -> Result<(Uuid, Value), Code> {
        let id = Uuid::new_v4();
        sqlx::query("INSERT INTO synthamint_jobs(id,owner_digest,status) VALUES ($1,$2,'pending')")
            .bind(id)
            .bind(digest(owner))
            .execute(&self.pool)
            .await
            .map_err(unavailable)?;
        let result = self.provider.generate(input).await;
        let status = if result.is_ok() { "ready" } else { "failed" };
        sqlx::query("UPDATE synthamint_jobs SET status=$2,output=$3 WHERE id=$1")
            .bind(id)
            .bind(status)
            .bind(result.as_ref().ok().map(Db))
            .execute(&self.pool)
            .await
            .map_err(unavailable)?;
        result.map(|v| (id, v)).map_err(|e| match e {
            Failure::Invalid => Code::UNPROCESSABLE_ENTITY,
            Failure::Limited => Code::TOO_MANY_REQUESTS,
            Failure::Upstream => Code::BAD_GATEWAY,
        })
    }

    pub async fn collaborate(&self, store: Store, session: Session) {
        let jobs = self.clone();
        tokio::spawn(async move {
            let result = jobs
                .run(
                    Owner::Session(session.id),
                    Request::Image {
                        prompt: session.blended_prompt().unwrap_or_default(),
                    },
                )
                .await;
            let outcome = match result {
                Ok((id, _)) => Outcome::ImageReady(id),
                Err(_) => Outcome::GenerationFailed,
            };
            if store
                .record(session.id, session.revision, outcome)
                .await
                .is_err()
            {
                tracing::warn!("discarded expired or superseded collaboration result");
            }
        });
    }
}

async fn generate(
    State(jobs): State<Jobs>,
    headers: HeaderMap,
    Json(input): Json<Request>,
) -> Result<Json<Value>, Code> {
    jobs.gateway.check(&headers)?;
    let owner = Owner::Personal(owner(&headers)?);
    let (id, result) = tokio::spawn(async move { jobs.run(owner, input).await })
        .await
        .map_err(|_| Code::SERVICE_UNAVAILABLE)??;
    Ok(Json(json!({"id":id,"result":result})))
}
pub async fn read(pool: &PgPool, id: Uuid, owner: Owner) -> Result<Value, Code> {
    let Db(value):Db<Value>=sqlx::query_scalar("SELECT output FROM synthamint_jobs WHERE id=$1 AND status='ready' AND owner_digest=$2 AND created_at>now()-interval '24 hours'")
 .bind(id).bind(digest(owner)).fetch_optional(pool).await.map_err(unavailable)?.ok_or(Code::NOT_FOUND)?;
    Ok(value)
}
async fn retrieve(
    State(jobs): State<Jobs>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<impl axum::response::IntoResponse, Code> {
    jobs.gateway.check(&headers)?;
    let value = read(&jobs.pool, id, Owner::Personal(owner(&headers)?)).await?;
    Ok(([(header::CACHE_CONTROL, "no-store")], Json(value)))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    #[ignore = "requires isolated PostgreSQL"]
    async fn result_access() {
        let pool = PgPool::connect(&env::var("SYNTHA_TEST_DATABASE_URL").unwrap())
            .await
            .unwrap();
        collaboration::MIGRATOR.run(&pool).await.unwrap();
        let id = Uuid::new_v4();
        let owner = Owner::Personal(Uuid::new_v4());
        sqlx::query(
            "INSERT INTO synthamint_jobs(id,owner_digest,status,output) VALUES ($1,$2,'ready',$3)",
        )
        .bind(id)
        .bind(digest(owner))
        .bind(Db(json!({"story":"saved"})))
        .execute(&pool)
        .await
        .unwrap();
        assert_eq!(read(&pool, id, owner).await.unwrap()["story"], "saved");
        assert_eq!(
            read(&pool, id, Owner::Session(Uuid::new_v4())).await,
            Err(Code::NOT_FOUND)
        );
        assert_eq!(
            Gateway("secret".into()).check(&HeaderMap::new()),
            Err(Code::FORBIDDEN)
        );
    }
}
