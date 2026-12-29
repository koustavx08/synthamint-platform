mod fuji;
mod jobs;
mod sessions;
mod uploads;
use axum::{
    Json, Router,
    extract::DefaultBodyLimit,
    http::StatusCode,
    routing::{get, post},
};
use domain::Blend;
use serde::Serialize;
use utoipa::{OpenApi, ToSchema};

#[derive(Serialize, ToSchema)]
struct Blended {
    prompt: String,
}

#[utoipa::path(
    post, path = "/api/v1/blend", request_body = Blend,
    responses(
        (status = 200, body = Blended),
        (status = 400, description = "Invalid JSON"),
        (status = 413, description = "Body exceeds 16 KiB"),
        (status = 415, description = "Expected application/json"),
        (status = 422, description = "Invalid prompts or weights")
    )
)]
async fn blend(Json(input): Json<Blend>) -> Result<Json<Blended>, StatusCode> {
    input
        .render()
        .map(|prompt| Json(Blended { prompt }))
        .ok_or(StatusCode::UNPROCESSABLE_ENTITY)
}

#[derive(OpenApi)]
#[openapi(paths(blend), components(schemas(Blend, domain::Strategy, Blended)))]
struct Spec;

fn app() -> Router {
    Router::new()
        .route(
            "/health",
            get(|| async { Json(serde_json::json!({"status":"ok"})) }),
        )
        .route(
            "/api/v1/openapi.json",
            get(|| async { Json(Spec::openapi()) }),
        )
        .route("/api/v1/blend", post(blend))
        .layer(DefaultBodyLimit::max(16 * 1024))
}

#[tokio::main]
async fn main() -> std::io::Result<()> {
    tracing_subscriber::fmt().with_ansi(false).init();
    let router = fuji::routes(uploads::configure(sessions::configure(app()).await?)?);
    let listener = tokio::net::TcpListener::bind(
        std::env::var("SYNTHA_BIND").unwrap_or_else(|_| "127.0.0.1:3100".into()),
    )
    .await?;
    tracing::info!(address=%listener.local_addr()?,"listening");
    axum::serve(listener, router)
        .with_graceful_shutdown(shutdown())
        .await
}

async fn shutdown() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        let mut terminate = signal(SignalKind::terminate()).expect("install SIGTERM handler");
        tokio::select! {
            _ = terminate.recv() => (),
            _ = tokio::signal::ctrl_c() => (),
        }
    }
    #[cfg(not(unix))]
    let _ = tokio::signal::ctrl_c().await;
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        body::{Body, to_bytes},
        http::Request,
    };
    use tower::ServiceExt;
    #[tokio::test]
    async fn blend_contract() {
        for (strategy, expected) in [
            ("merge", "a, combined with b"),
            (
                "style-transfer",
                "a rendered in the artistic style of: b, professional artwork, detailed, vibrant",
            ),
            ("weighted", "((a)) [b]"),
            (
                "fusion",
                "A masterful fusion of (a) seamlessly blended with (b), creating a harmonious artistic synthesis that combines the best elements of both visions, professional digital art, highly detailed, cinematic lighting",
            ),
            ("bad", ""),
        ] {
            let payload = serde_json::json!({
                "prompts": ["a", "b"],
                "weights": [0.8, 0.2],
                "strategy": strategy
            });
            let req = Request::post("/api/v1/blend")
                .header("content-type", "application/json")
                .body(Body::from(payload.to_string()))
                .unwrap();
            let res = app().oneshot(req).await.unwrap();
            if expected.is_empty() {
                assert_eq!(res.status(), 422);
                continue;
            }
            assert_eq!(res.status(), 200);
            let out = to_bytes(res.into_body(), 1024).await.unwrap();
            assert_eq!(
                serde_json::from_slice::<serde_json::Value>(&out).unwrap()["prompt"],
                expected
            );
        }
    }
}
