use crate::{
    jobs::{Gateway, Owner},
    sessions::token,
};
use axum::{
    Json, Router,
    extract::{Path, State},
    http::{HeaderMap, StatusCode as Code, header},
    response::IntoResponse,
    routing::{get, post},
};
use blockchain::{B256, Fuji};
use collaboration::{Outcome, Role, Session, Status, Store, Uuid};
use serde::Deserialize;
use serde_json::{Value, json};

pub fn enabled() -> bool {
    std::env::var("SYNTHA_FUJI").as_deref() == Ok("true")
}
fn client() -> Result<Fuji, Code> {
    Fuji::new().map_err(|_| Code::SERVICE_UNAVAILABLE)
}
pub fn routes(router: Router) -> Router {
    if !enabled() {
        return router;
    }
    router
        .route("/api/v1/fuji/price", get(price))
        .route("/api/v1/fuji/transactions/{hash}", get(transaction))
}
async fn price() -> Result<impl IntoResponse, Code> {
    let data = client()?.quote().await.map_err(|_| Code::BAD_GATEWAY)?;
    Ok(([(header::CACHE_CONTROL, "no-store")], Json(data)))
}
async fn transaction(Path(hash): Path<B256>) -> Result<impl IntoResponse, Code> {
    let result = client()?
        .transaction(hash)
        .await
        .map_err(|_| Code::BAD_GATEWAY)?;
    Ok(([(header::CACHE_CONTROL, "no-store")], Json(result)))
}

#[derive(Clone)]
struct Mint {
    store: Store,
    gateway: Gateway,
    pinata: storage::Pinata,
}
pub fn sessions(router: Router, store: &Store) -> std::io::Result<Router> {
    let Ok(key) = std::env::var("SYNTHA_PINATA_JWT") else {
        return Ok(router);
    };
    if !enabled() {
        return Ok(router);
    }
    let state = Mint {
        store: store.clone(),
        gateway: Gateway::load()?,
        pinata: storage::Pinata::new(key)
            .map_err(|_| std::io::Error::other("Pinata configuration"))?,
    };
    Ok(router.merge(
        Router::new()
            .route("/api/v1/collaboration/sessions/{id}/pin", post(pin))
            .route("/api/v1/collaboration/sessions/{id}/confirm", post(confirm))
            .layer(axum::extract::DefaultBodyLimit::max(16384))
            .with_state(state),
    ))
}
impl Mint {
    async fn approved(&self, id: Uuid, h: &HeaderMap) -> Result<Session, Code> {
        self.gateway.check(h)?;
        let (s, role) = self
            .store
            .resume(id, token(h)?)
            .await
            .map_err(|_| Code::UNAUTHORIZED)?;
        if role != Role::Host
            || s.is_preview
            || s.status != Status::Minting
            || !s.host_approved
            || !s.guest_approved
        {
            return Err(Code::FORBIDDEN);
        }
        Ok(s)
    }
    async fn uri(&self, id: Uuid) -> Result<Option<String>, Code> {
        sqlx::query_scalar("SELECT uri FROM synthamint_mint_pins WHERE session_id=$1")
            .bind(id)
            .fetch_optional(self.store.pool())
            .await
            .map_err(|_| Code::SERVICE_UNAVAILABLE)
    }
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Metadata {
    name: String,
    description: String,
}
async fn pin(
    State(m): State<Mint>,
    Path(id): Path<Uuid>,
    h: HeaderMap,
    Json(meta): Json<Metadata>,
) -> Result<Json<Value>, Code> {
    let s = m.approved(id, &h).await?;
    if let Some(uri) = m.uri(id).await? {
        return Ok(Json(json!({"uri":uri})));
    }
    let data = crate::jobs::read(
        m.store.pool(),
        s.image_id.ok_or(Code::CONFLICT)?,
        Owner::Session(id),
    )
    .await?;
    let metadata = json!({"name":meta.name,"description":meta.description,"attributes":[
    {"trait_type":"Host Artist","value":s.host},{"trait_type":"Guest Artist","value":s.guest},
    {"trait_type":"Blending Strategy","value":s.blending_strategy},
    {"trait_type":"Host Prompt","value":s.host_prompt},{"trait_type":"Guest Prompt","value":s.guest_prompt}
    ]});
    if !storage::valid_metadata(&metadata) {
        return Err(Code::UNPROCESSABLE_ENTITY);
    }
    let bytes = tokio::task::spawn_blocking(move || {
        media::normalize(data["url"].as_str().unwrap_or_default())
    })
    .await
    .map_err(|_| Code::INTERNAL_SERVER_ERROR)?
    .map_err(|_| Code::UNPROCESSABLE_ENTITY)?;
    let hashes = m
        .pinata
        .pin(bytes, metadata)
        .await
        .ok_or(Code::BAD_GATEWAY)?;
    let uri = format!(
        "{}{}",
        storage::GATEWAY,
        hashes["metadataHash"].as_str().ok_or(Code::BAD_GATEWAY)?
    );
    sqlx::query("INSERT INTO synthamint_mint_pins (session_id,uri) VALUES ($1,$2) ON CONFLICT(session_id) DO NOTHING")
 .bind(id).bind(uri).execute(m.store.pool()).await.map_err(|_|Code::CONFLICT)?;
    Ok(Json(json!({"uri":m.uri(id).await?.ok_or(Code::CONFLICT)?})))
}
#[derive(Deserialize)]
struct Confirmation {
    hash: B256,
}
async fn confirm(
    State(m): State<Mint>,
    Path(id): Path<Uuid>,
    h: HeaderMap,
    Json(input): Json<Confirmation>,
) -> Result<Json<Session>, Code> {
    let s = m.approved(id, &h).await?;
    let uri = m.uri(id).await?.ok_or(Code::CONFLICT)?;
    client()?
        .collaborative_receipt(
            input.hash,
            s.host,
            s.guest.ok_or(Code::CONFLICT)?,
            &s.host_prompt,
            &s.guest_prompt,
            &uri,
        )
        .await
        .map_err(|_| Code::CONFLICT)?;
    m.store
        .record(id, s.revision, Outcome::MintConfirmed(input.hash))
        .await
        .map(Json)
        .map_err(|_| Code::CONFLICT)
}

pub fn indexing() -> bool {
    std::env::var("SYNTHA_INDEX").as_deref() == Ok("true")
}

pub async fn index(router: Router, store: &Store) -> std::io::Result<Router> {
    use std::time::{Duration, Instant};
    if !indexing() {
        return Ok(router);
    }
    if !enabled() {
        return Err(std::io::Error::other("Index requires SYNTHA_FUJI=true"));
    }
    let db = store.pool().clone();
    let rpc = Fuji::new().map_err(std::io::Error::other)?;
    blockchain::index::gallery(&db)
        .await
        .map_err(std::io::Error::other)?;
    let (publish, snapshot) = tokio::sync::watch::channel(None);
    tokio::spawn(async move {
        loop {
            let result = rpc.sync(&db).await;
            let mut delay = 20;
            let fresh = match result {
                Ok(true) => blockchain::index::gallery(&db)
                    .await
                    .ok()
                    .map(|data| (Instant::now(), data)),
                Ok(false) => {
                    delay = 1;
                    None
                }
                Err(reason) => {
                    tracing::warn!(reason, "Fuji sync failed");
                    None
                }
            };
            publish.send_replace(fresh);
            tokio::time::sleep(Duration::from_secs(delay)).await;
        }
    });
    Ok(router.route(
        "/api/v1/fuji/gallery",
        get(move || async move {
            let data = snapshot
                .borrow()
                .clone()
                .filter(|(at, _)| at.elapsed() < Duration::from_secs(90))
                .ok_or(Code::SERVICE_UNAVAILABLE)?;
            Ok::<_, Code>(([(header::CACHE_CONTROL, "no-store")], Json(data.1)))
        }),
    ))
}
