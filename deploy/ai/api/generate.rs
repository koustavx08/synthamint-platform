use ai::{Failure, Provider, Request};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, State},
    http::{HeaderMap, StatusCode},
    routing::post,
};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    env,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tower::Layer;
use vercel_runtime::{Error, axum::VercelLayer};

#[derive(Clone)]
struct App {
    provider: Provider,
    clients: Arc<Mutex<HashMap<String, u8>>>,
    start: Arc<Mutex<Instant>>,
}

async fn generate(
    State(app): State<App>,
    headers: HeaderMap,
    Json(input): Json<Request>,
) -> Result<Json<Value>, StatusCode> {
    if headers.get("origin").and_then(|v| v.to_str().ok())
        != Some("https://synthamint-platform.vercel.app")
    {
        return Err(StatusCode::FORBIDDEN);
    }
    {
        let mut start = app
            .start
            .lock()
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
        let mut clients = app
            .clients
            .lock()
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
        if start.elapsed() >= Duration::from_secs(60) {
            clients.clear();
            *start = Instant::now();
        }
        let ip = headers
            .get("x-vercel-forwarded-for")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("shared");
        if clients.len() >= 512 {
            return Err(StatusCode::TOO_MANY_REQUESTS);
        }
        let count = clients.entry(ip.to_owned()).or_default();
        if *count >= 12 {
            return Err(StatusCode::TOO_MANY_REQUESTS);
        }
        *count += 1;
    }
    let result = app
        .provider
        .generate(input)
        .await
        .map_err(|err| match err {
            Failure::Invalid => StatusCode::UNPROCESSABLE_ENTITY,
            Failure::Limited => StatusCode::TOO_MANY_REQUESTS,
            Failure::Upstream => StatusCode::BAD_GATEWAY,
        })?;
    Ok(Json(json!({"result":result})))
}

#[tokio::main]
async fn main() -> Result<(), Error> {
    let provider = Provider::cloudflare(
        env::var("SYNTHA_CF_ACCOUNT_ID")?,
        env::var("SYNTHA_CF_AI_TOKEN")?,
    )
    .map_err(|_| "invalid provider configuration")?;
    let app = Router::new()
        .fallback(post(generate))
        .layer(DefaultBodyLimit::max(32768))
        .with_state(App {
            provider,
            clients: Default::default(),
            start: Arc::new(Mutex::new(Instant::now())),
        });
    vercel_runtime::run(VercelLayer::new().layer(app)).await
}
