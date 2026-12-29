use axum::{
    Extension,
    extract::{
        Path, State, WebSocketUpgrade,
        ws::{Message, WebSocket},
    },
    http::{HeaderMap, StatusCode, header},
    response::Response,
};
use base64::{Engine, engine::general_purpose::STANDARD};
use collaboration::{Error, Store, Uuid};
use serde::Deserialize;
use serde_json::json;
use tokio::time::{Duration, interval, timeout};

#[derive(Clone, Copy)]
pub(super) struct Preview(pub bool);

pub(super) async fn upgrade(
    State(store): State<Store>,
    Path(id): Path<Uuid>,
    Extension(preview): Extension<Preview>,
    Extension(jobs): Extension<Option<crate::jobs::Jobs>>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Result<Response, StatusCode> {
    // Browser clients must match the configured app. Non-browser callers
    // still have to authenticate with a participant token in the first frame.
    if let Some(origin) = headers.get(header::ORIGIN) {
        let origin = origin.to_str().map_err(|_| StatusCode::FORBIDDEN)?;
        let audience = store.audience();
        if origin != format!("https://{audience}") && origin != format!("http://{audience}") {
            return Err(StatusCode::FORBIDDEN);
        }
    }
    Ok(ws
        .max_frame_size(256)
        .max_message_size(256)
        .on_upgrade(move |socket| stream(socket, store, id, preview, jobs.is_some())))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Auth {
    token: Uuid,
}

async fn send(socket: &mut WebSocket, value: serde_json::Value) -> bool {
    matches!(
        timeout(
            Duration::from_secs(5),
            socket.send(Message::Text(value.to_string().into()))
        )
        .await,
        Ok(Ok(()))
    )
}

async fn stream(mut socket: WebSocket, store: Store, id: Uuid, preview: Preview, ai: bool) {
    let Ok(Some(Ok(Message::Text(text)))) = timeout(Duration::from_secs(5), socket.recv()).await
    else {
        return;
    };
    let Ok(Auth { token }) = serde_json::from_str(&text) else {
        send(&mut socket, json!({"error":"unauthorized"})).await;
        return;
    };
    // Read through PostgreSQL so other replicas' commits are visible too.
    // Only hold a pool connection during a query, never while waiting on a peer.
    let mut ticks = interval(Duration::from_secs(1));
    ticks.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let mut last = None;
    let mut idle = 0;
    loop {
        tokio::select! {
            frame=socket.recv()=>match frame{
                Some(Ok(Message::Ping(_)|Message::Pong(_)))=>continue,
                _=>break,
            },
            _=ticks.tick()=>{}
        }
        let (session, role) = match store.resume(id, token).await {
            Ok(value) => value,
            Err(Error::Unauthorized) => {
                send(&mut socket, json!({"error":"unauthorized"})).await;
                break;
            }
            Err(_) => break,
        };
        let event = if last != Some(session.revision) {
            last = Some(session.revision);
            let image = if session.is_preview {
                session.image_id.map(preview_image)
            } else if let Some(image_id) = session.image_id {
                match crate::jobs::read(store.pool(), image_id, crate::jobs::Owner::Session(id))
                    .await
                {
                    Ok(mut value) => value["url"].take().as_str().map(str::to_owned),
                    Err(_) => break,
                }
            } else {
                None
            };
            json!({"type":"snapshot","session":session,"role":role,"preview":preview.0,"ai":ai,"generatedImage":image})
        } else {
            idle += 1;
            if idle < 10 {
                continue;
            }
            json!({"type":"heartbeat"})
        };
        idle = 0;
        if !send(&mut socket, event).await {
            break;
        }
    }
}

// A deterministic test card, rendered from server-generated numbers only.
// No client URLs, prompts or markup are interpolated.
fn preview_image(id: Uuid) -> String {
    let bytes = id.as_bytes();
    let hue = u32::from(bytes[0]) * 360 / 256;
    let accent = (hue + 110) % 360;
    let x = 120 + u16::from(bytes[1]);
    let y = 90 + u16::from(bytes[2]) / 3;
    let svg = format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 320" width="512" height="320">
    <defs><linearGradient id="sky" x2="0" y2="1">
    <stop stop-color="hsl({hue},65%,26%)"/><stop offset="1" stop-color="hsl({accent},82%,70%)"/>
    </linearGradient></defs>
    <rect width="512" height="320" fill="url(#sky)"/>
    <circle cx="{x}" cy="{y}" r="60" fill="#fff4ce"/>
    <path fill="#142347" d="M0 180 Q100 130 240 211 T512 159 V320 H0Z"/>
    <path fill="#101629" d="M0 231 Q150 275 290 215 T512 268 V320 H0Z"/>
    <text x="24" y="295" font-family="sans-serif" font-size="14" fill="white">SynthaMint · Session preview</text></svg>"##
    );
    format!("data:image/svg+xml;base64,{}", STANDARD.encode(svg))
}

#[test]
fn preview_handles_the_full_color_range() {
    let image = preview_image(Uuid::from_bytes([255; 16]));
    let (_, payload) = image.split_once(',').unwrap();
    let svg = String::from_utf8(STANDARD.decode(payload).unwrap()).unwrap();
    assert!(svg.contains("hsl(358,65%,26%)"));
}
