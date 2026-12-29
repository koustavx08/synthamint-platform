//! HTTP commands and native WebSocket snapshots for the opt-in session API.
mod stream;
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, State},
    http::{HeaderMap, StatusCode, header},
    middleware,
    response::Response,
    routing::{get, post},
};
use collaboration::{Action, Address, Challenge, Error, Grant, Session, Signature, Store, Uuid};
use serde::Deserialize;
use std::{env, io, time::Duration};

pub async fn configure(router: Router) -> io::Result<Router> {
    let url = match env::var("SYNTHA_COLLAB_DATABASE_URL") {
        Ok(url) => url,
        Err(env::VarError::NotPresent)
            if env::var_os("SYNTHA_OPENAI_KEY").is_none()
                && env::var_os("SYNTHA_CF_ACCOUNT_ID").is_none()
                && env::var_os("SYNTHA_CF_AI_TOKEN").is_none()
                && !crate::fuji::indexing() =>
        {
            return Ok(router.route("/ready", get(|| async { StatusCode::OK })));
        }
        Err(env::VarError::NotPresent) => {
            return Err(io::Error::other(
                "AI and indexing require SYNTHA_COLLAB_DATABASE_URL",
            ));
        }
        Err(_) => return Err(io::Error::other("Invalid collaboration URL")),
    };
    let audience = env::var("SYNTHA_COLLAB_AUDIENCE")
        .map_err(|_| io::Error::other("Set SYNTHA_COLLAB_AUDIENCE to the public app hostname"))?;
    let store = Store::connect(&url, audience).await.map_err(|_| {
        io::Error::other("Check collaboration configuration, connectivity and migrations")
    })?;
    let (router, jobs) = crate::jobs::configure(router, &store)?;
    let router = crate::fuji::sessions(router, &store)?;
    let router = crate::fuji::index(router, &store).await?;
    let pool = store.pool().clone();
    let router = router.route(
        "/ready",
        get(move || async move {
            match tokio::time::timeout(
                Duration::from_secs(4),
                sqlx::query("SELECT 1").execute(&pool),
            )
            .await
            {
                Ok(Ok(_)) => StatusCode::OK,
                _ => StatusCode::SERVICE_UNAVAILABLE,
            }
        }),
    );
    let cleanup = store.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(300));
        loop {
            interval.tick().await;
            if cleanup.prune().await.is_err() {
                tracing::warn!("collaboration cleanup failed");
            }
        }
    });
    Ok(router.nest(
        "/api/v1/collaboration",
        routes(store).layer(axum::Extension(jobs)),
    ))
}

fn routes(store: Store) -> Router {
    Router::new()
        .route("/challenges", post(challenge))
        .route("/sessions", post(enter))
        .route("/sessions/{id}", get(resume))
        .route("/sessions/{id}/actions", post(act))
        .route("/sessions/{id}/stream", get(stream::upgrade))
        .layer(axum::Extension(stream::Preview(
            env::var("SYNTHA_COLLAB_PREVIEW").as_deref() == Ok("true"),
        )))
        .layer(DefaultBodyLimit::max(16 * 1024))
        .layer(middleware::map_response(
            |mut response: Response| async move {
                response.headers_mut().insert(
                    header::CACHE_CONTROL,
                    header::HeaderValue::from_static("no-store"),
                );
                response
            },
        ))
        .with_state(store)
}

fn status(error: Error) -> StatusCode {
    match error {
        Error::Invalid => StatusCode::UNPROCESSABLE_ENTITY,
        Error::Unauthorized => StatusCode::UNAUTHORIZED,
        Error::Conflict => StatusCode::CONFLICT,
        Error::Database(_) => {
            tracing::error!("collaboration storage operation failed");
            StatusCode::SERVICE_UNAVAILABLE
        }
    }
}

pub(crate) fn token(headers: &HeaderMap) -> Result<Uuid, StatusCode> {
    headers
        .get(header::AUTHORIZATION)
        .and_then(|h| h.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .and_then(|s| s.parse().ok())
        .ok_or(StatusCode::UNAUTHORIZED)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct RequestChallenge {
    wallet: Address,
    join_id: Option<Uuid>,
}

async fn challenge(
    State(store): State<Store>,
    Json(body): Json<RequestChallenge>,
) -> Result<Json<Challenge>, StatusCode> {
    store
        .challenge(body.wallet, body.join_id)
        .await
        .map(Json)
        .map_err(status)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Proof {
    challenge_id: Uuid,
    signature: String,
}

async fn enter(
    State(store): State<Store>,
    Json(proof): Json<Proof>,
) -> Result<Json<Grant>, StatusCode> {
    let signature = proof
        .signature
        .parse::<Signature>()
        .map_err(|_| StatusCode::UNAUTHORIZED)?;
    store
        .enter(proof.challenge_id, signature)
        .await
        .map(Json)
        .map_err(status)
}

async fn resume(
    State(store): State<Store>,
    Path(id): Path<Uuid>,
    headers: HeaderMap,
) -> Result<Json<serde_json::Value>, StatusCode> {
    let (session, role) = store.resume(id, token(&headers)?).await.map_err(status)?;
    Ok(Json(serde_json::json!({"session":session,"role":role})))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Update {
    revision: u64,
    action: Action,
}

async fn act(
    State(store): State<Store>,
    Path(id): Path<Uuid>,
    headers: HeaderMap,
    axum::Extension(preview): axum::Extension<stream::Preview>,
    axum::Extension(jobs): axum::Extension<Option<crate::jobs::Jobs>>,
    Json(body): Json<Update>,
) -> Result<Json<Session>, StatusCode> {
    if matches!(body.action, Action::Generate) && preview.0 {
        return store
            .preview(id, token(&headers)?, body.revision)
            .await
            .map(Json)
            .map_err(status);
    }
    if matches!(body.action, Action::Generate) {
        let jobs = jobs.ok_or(StatusCode::SERVICE_UNAVAILABLE)?;
        jobs.gateway.check(&headers)?;
        let session = store
            .act(id, token(&headers)?, body.revision, body.action)
            .await
            .map_err(status)?;
        let out = Json(session.clone());
        jobs.collaborate(store, session).await;
        return Ok(out);
    }
    store
        .act(id, token(&headers)?, body.revision, body.action)
        .await
        .map(Json)
        .map_err(status)
}
