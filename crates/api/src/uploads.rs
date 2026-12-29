use crate::jobs::Gateway;
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Request, State},
    http::StatusCode as Code,
    middleware::{self, Next},
    response::Response,
    routing::post,
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{env, io, sync::Arc};
use tokio::sync::Semaphore;

#[derive(Clone)]
struct Access {
    gateway: Gateway,
    slots: Arc<Semaphore>,
}

pub fn configure(router: Router) -> io::Result<Router> {
    let Ok(key) = env::var("SYNTHA_PINATA_JWT") else {
        return Ok(router);
    };
    if !ai::valid_secret(&key) {
        return Err(io::Error::other("Invalid Pinata credential"));
    }
    let service =
        storage::Pinata::new(key).map_err(|_| io::Error::other("Pinata client unavailable"))?;
    let access = Access {
        gateway: Gateway::load()?,
        slots: Arc::new(Semaphore::new(2)),
    };
    let endpoints = Router::new()
        .route(
            "/api/v1/media/compose",
            post(compose).layer(DefaultBodyLimit::max(52 << 20)),
        )
        .route(
            "/api/v1/storage/pin",
            post(pin).layer(DefaultBodyLimit::max(13 << 20)),
        )
        .layer(middleware::from_fn_with_state(access, guard))
        .with_state(service);
    Ok(router.merge(endpoints))
}

async fn guard(State(access): State<Access>, req: Request, next: Next) -> Result<Response, Code> {
    access.gateway.check(req.headers())?;
    let _slot = access
        .slots
        .try_acquire()
        .map_err(|_| Code::TOO_MANY_REQUESTS)?;
    Ok(next.run(req).await)
}

async fn compose(Json(input): Json<media::Panels>) -> Result<Json<Value>, Code> {
    let data = tokio::task::spawn_blocking(move || media::compose(input))
        .await
        .map_err(|_| Code::INTERNAL_SERVER_ERROR)?
        .map_err(|_| Code::UNPROCESSABLE_ENTITY)?;
    Ok(Json(json!({"comicUrl":data})))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Upload {
    image: String,
    metadata: Value,
}

async fn pin(
    State(service): State<storage::Pinata>,
    Json(body): Json<Upload>,
) -> Result<Json<Value>, Code> {
    if !storage::valid_metadata(&body.metadata) {
        return Err(Code::UNPROCESSABLE_ENTITY);
    }
    let bytes = tokio::task::spawn_blocking(move || media::normalize(&body.image))
        .await
        .map_err(|_| Code::INTERNAL_SERVER_ERROR)?
        .map_err(|_| Code::UNPROCESSABLE_ENTITY)?;
    service
        .pin(bytes, body.metadata)
        .await
        .map(Json)
        .ok_or(Code::BAD_GATEWAY)
}
