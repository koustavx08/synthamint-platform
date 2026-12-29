use base64::{Engine, engine::general_purpose::STANDARD};
use reqwest::{Client, StatusCode, redirect::Policy};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

const MODEL: &str = "gpt-5.4-mini";
const IMAGE: &str = "gpt-image-1.5";

#[derive(Deserialize, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "lowercase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Request {
    Image {
        prompt: String,
    },
    Story {
        prompts: Vec<String>,
        use_comic_style: bool,
        character_dialogue: bool,
        max_length: u32,
        temperature: f64,
    },
}
#[derive(Debug, PartialEq)]
pub enum Failure {
    Invalid,
    Limited,
    Upstream,
}

impl Request {
    fn payload(&self) -> Result<(&'static str, Value), Failure> {
        match self {
            Self::Image { prompt }
                if !prompt.trim().is_empty() && prompt.len() <= 9000 && !prompt.contains('\0') =>
            {
                Ok((
                    "images/generations",
                    json!({"model":IMAGE,"prompt":prompt,"size":"1024x1024","quality":"medium","output_format":"png","n":1}),
                ))
            }
            Self::Story {
                prompts,
                use_comic_style,
                character_dialogue,
                max_length,
                temperature,
            } if (1..=6).contains(&prompts.len())
                && prompts.iter().all(|s| domain::valid_prompt(s))
                && (1..=4096).contains(max_length)
                && (0.0..=2.0).contains(temperature) =>
            {
                let form = if *use_comic_style {
                    "a comic script with one panel for each input"
                } else {
                    "a continuous narrative"
                };
                let dialogue = if *character_dialogue {
                    "Include dialogue."
                } else {
                    "Use narration only."
                };
                Ok((
                    "chat/completions",
                    json!({"model":MODEL,"messages":[
 {"role":"system","content":format!("Write {form}. {dialogue} Return the story alone.")},
 {"role":"user","content":prompts.join("\n")}],"max_completion_tokens":max_length,"temperature":temperature}),
                ))
            }
            _ => Err(Failure::Invalid),
        }
    }
    fn result(&self, value: Value) -> Result<Value, Failure> {
        match self {
            Self::Story { .. } => {
                let story = value
                    .pointer("/choices/0/message/content")
                    .and_then(Value::as_str)
                    .filter(|s| !s.trim().is_empty() && s.len() <= 65536)
                    .ok_or(Failure::Upstream)?;
                Ok(json!({"story":story,"metadata":{"model":MODEL}}))
            }
            Self::Image { .. } => {
                let data = value
                    .pointer("/data/0/b64_json")
                    .and_then(Value::as_str)
                    .ok_or(Failure::Upstream)?;
                let raw = STANDARD.decode(data).map_err(|_| Failure::Upstream)?;
                if !raw.starts_with(b"\x89PNG\r\n\x1a\n") || raw.len() > 6 * 1024 * 1024 {
                    return Err(Failure::Upstream);
                }
                Ok(json!({"url":format!("data:image/png;base64,{data}")}))
            }
        }
    }
}

#[derive(Clone)]
pub struct Provider {
    client: Client,
    key: String,
    origin: String,
    budget: Arc<Mutex<(Instant, u32)>>,
    slots: Arc<tokio::sync::Semaphore>,
}
pub fn valid_secret(key: &str) -> bool {
    (20..=4096).contains(&key.len())
        && key.bytes().all(|b| b.is_ascii_graphic())
        && !key.starts_with("your_")
}
impl Provider {
    pub fn new(key: String) -> Result<Self, Failure> {
        if !valid_secret(&key) {
            return Err(Failure::Invalid);
        }
        Ok(Self {
            client: Client::builder()
                .redirect(Policy::none())
                .connect_timeout(Duration::from_secs(5))
                .timeout(Duration::from_secs(90))
                .build()
                .map_err(|_| Failure::Invalid)?,
            key,
            origin: "https://api.openai.com/v1".into(),
            budget: Arc::new(Mutex::new((Instant::now(), 0))),
            slots: Arc::new(tokio::sync::Semaphore::new(6)),
        })
    }
    pub async fn generate(&self, request: Request) -> Result<Value, Failure> {
        let (path, body) = request.payload()?;
        let _permit = self.slots.try_acquire().map_err(|_| Failure::Limited)?;
        {
            let mut limits = self.budget.lock().map_err(|_| Failure::Limited)?;
            if limits.0.elapsed() >= Duration::from_secs(60) {
                *limits = (Instant::now(), 0)
            }
            if limits.1 >= 24 {
                return Err(Failure::Limited);
            }
            limits.1 += 1;
        }
        let started = Instant::now();
        let result = tokio::time::timeout(Duration::from_secs(95), self.send(path, body))
            .await
            .map_err(|_| Failure::Upstream)
            .and_then(|v| v)
            .and_then(|v| request.result(v));
        tracing::info!(
            operation = path,
            elapsed_ms = started.elapsed().as_millis(),
            success = result.is_ok(),
            "generation finished"
        );
        result
    }
    async fn send(&self, path: &str, body: Value) -> Result<Value, Failure> {
        for attempt in 0..2 {
            let mut response = match self
                .client
                .post(format!("{}/{path}", self.origin))
                .bearer_auth(&self.key)
                .json(&body)
                .send()
                .await
            {
                Ok(res) if res.status() == StatusCode::TOO_MANY_REQUESTS => {
                    if attempt == 1 {
                        return Err(Failure::Limited);
                    }
                    let delay = res
                        .headers()
                        .get("retry-after")
                        .and_then(|v| v.to_str().ok())
                        .and_then(|s| s.parse::<u64>().ok())
                        .unwrap_or(1);
                    if delay > 3 {
                        return Err(Failure::Limited);
                    }
                    tokio::time::sleep(Duration::from_secs(delay)).await;
                    continue;
                }
                Ok(res) if res.status().is_success() => res,
                _ => return Err(Failure::Upstream),
            };
            let mut bytes = Vec::new();
            while let Some(chunk) = response.chunk().await.map_err(|_| Failure::Upstream)? {
                if bytes.len() + chunk.len() > 9 * 1024 * 1024 {
                    return Err(Failure::Upstream);
                }
                bytes.extend_from_slice(&chunk);
            }
            return serde_json::from_slice(&bytes).map_err(|_| Failure::Upstream);
        }
        Err(Failure::Upstream)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{Json, Router, routing::post};
    #[tokio::test]
    async fn adapters_and_limits() {
        assert!(Provider::new("your_openai_api_key_here".into()).is_err());
        let mut provider = Provider::new("x".repeat(32)).unwrap();
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        provider.origin = format!("http://{}", listener.local_addr().unwrap());
        let calls = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let app = Router::new()
            .route(
                "/chat/completions",
                post(|Json(b): Json<Value>| async move {
                    assert_eq!(b["model"], MODEL);
                    Json(json!({"choices":[{"message":{"content":"Story"}}]}))
                }),
            )
            .route(
                "/images/generations",
                post(move || {
                    let count = calls.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                    async move {
                        if count == 0 {
                            (
                                StatusCode::TOO_MANY_REQUESTS,
                                [("retry-after", "0")],
                                Json(json!({})),
                            )
                        } else {
                            (
                                StatusCode::OK,
                                [("retry-after", "0")],
                                Json(json!({"data":[{"b64_json":"iVBORw0KGgo="}]})),
                            )
                        }
                    }
                }),
            );
        let task = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let input = || Request::Image {
            prompt: "sea".into(),
        };
        assert_eq!(
            provider.generate(input()).await.unwrap()["url"],
            "data:image/png;base64,iVBORw0KGgo="
        );
        let s = Request::Story {
            prompts: vec!["moon".into()],
            use_comic_style: true,
            character_dialogue: true,
            max_length: 100,
            temperature: 0.5,
        };
        assert_eq!(provider.generate(s).await.unwrap()["story"], "Story");
        assert_eq!(
            provider
                .generate(Request::Image { prompt: " ".into() })
                .await,
            Err(Failure::Invalid)
        );
        assert_eq!(
            input().result(json!({"data":[{"url":"http://localhost"}]})),
            Err(Failure::Upstream)
        );
        provider.budget.lock().unwrap().1 = 24;
        assert_eq!(provider.generate(input()).await, Err(Failure::Limited));
        task.abort();
    }
}
