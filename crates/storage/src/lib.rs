//! Pinata v3 uploads. No user-supplied URLs or credentials.
use reqwest::{
    Client,
    multipart::{Form, Part},
    redirect::Policy,
};
use serde_json::{Value, json};
use std::time::Duration;

/// Prefix for links stored in new tokens; wallets load these without an IPFS setting.
pub const GATEWAY: &str = "https://gateway.pinata.cloud/ipfs/";

pub fn valid_cid(s: &str) -> bool {
    s.len() <= 128
        && s.parse::<cid::Cid>().is_ok_and(|cid| {
            cid.to_string() == s
                && matches!(cid.codec(), 0x55 | 0x70 | 0x0129)
                && cid.hash().code() == 0x12
                && cid.hash().size() == 32
        })
}

fn text(v: &Value, max: usize) -> bool {
    v.as_str()
        .is_some_and(|s| !s.trim().is_empty() && s.len() <= max && !s.contains('\0'))
}
pub fn valid_metadata(m: &Value) -> bool {
    let Some(map) = m.as_object() else {
        return false;
    };
    text(&m["name"], 256)
        && text(&m["description"], 32768)
        && map.iter().all(|(k, v)| match k.as_str() {
            "name" | "description" => true,
            "type" => v == "ComicNFT",
            "story" => text(v, 65536),
            "modelId" | "style" | "aiModel" | "generatedAt" => text(v, 256),
            "useComicStyle" | "characterDialogue" => v.is_boolean(),
            "maxLength" | "temperature" | "processingTime" => v.is_number(),
            "attributes" => v.as_array().is_some_and(|a| {
                a.len() <= 32
                    && a.iter().all(|x| {
                        x.as_object().is_some_and(|o| o.len() == 2)
                            && text(&x["trait_type"], 128)
                            && (text(&x["value"], 32768) || x["value"].is_number())
                    })
            }),
            _ => false,
        })
}

#[derive(Clone)]
pub struct Pinata {
    client: Client,
    key: String,
    url: String,
}
impl Pinata {
    pub fn new(key: String) -> Result<Self, reqwest::Error> {
        Ok(Self {
            client: Client::builder()
                .timeout(Duration::from_secs(35))
                .connect_timeout(Duration::from_secs(5))
                .redirect(Policy::none())
                .build()?,
            key,
            url: "https://uploads.pinata.cloud/v3/files".into(),
        })
    }
    async fn file(&self, bytes: Vec<u8>, name: &'static str, mime: &str) -> Option<String> {
        let part = Part::bytes(bytes).file_name(name).mime_str(mime).ok()?;
        let form = Form::new().text("network", "public").part("file", part);
        let mut res = self
            .client
            .post(&self.url)
            .bearer_auth(&self.key)
            .multipart(form)
            .send()
            .await
            .ok()?;
        if !res.status().is_success() {
            return None;
        }
        let mut data = Vec::new();
        while let Some(chunk) = res.chunk().await.ok()? {
            if data.len() + chunk.len() > 16384 {
                return None;
            }
            data.extend_from_slice(&chunk)
        }
        let value: Value = serde_json::from_slice(&data).ok()?;
        let id = value.pointer("/data/cid")?.as_str()?;
        valid_cid(id).then(|| id.to_owned())
    }
    pub async fn pin(&self, png: Vec<u8>, mut metadata: Value) -> Option<Value> {
        if !valid_metadata(&metadata) {
            return None;
        }
        let image = self.file(png, "art.png", "image/png").await?;
        metadata["image"] = json!(format!("{GATEWAY}{image}"));
        let document = self
            .file(
                serde_json::to_vec(&metadata).ok()?,
                "metadata.json",
                "application/json",
            )
            .await?;
        Some(json!({"imageHash":image,"metadataHash":document}))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{Json, Router, routing::post};
    const CID: &str = "QmYwAPJzv5CZsnAzt8auVZRnG1zwUYjJ3L7pANM6APZQDr";
    #[tokio::test]
    async fn verifies_metadata_and_upload_order() {
        assert!(valid_cid(CID));
        assert!(!valid_cid("ipfs://fake/../../a"));
        let m = json!({"name":"Art","description":"Test"});
        assert!(valid_metadata(&m));
        assert!(!valid_metadata(
            &json!({"name":"x","description":"test","image":"https://example.com"})
        ));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut service = Pinata::new("fixture".into()).unwrap();
        service.url = format!("http://{}", listener.local_addr().unwrap());
        let app = Router::new()
            .route(
                "/",
                post(|body: axum::body::Bytes| async move {
                    let content = String::from_utf8_lossy(&body);
                    if content.contains("metadata.json") {
                        assert!(content.contains(&format!("{GATEWAY}{CID}")))
                    }
                    Json(json!({"data":{"cid":CID}}))
                }),
            )
            .route(
                "/bad",
                post(|| async { Json(json!({"data":{"cid":"invalid"}})) }),
            );
        let task = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        assert_eq!(
            service.pin(vec![1], m.clone()).await.unwrap()["metadataHash"],
            CID
        );
        service.url.push_str("/bad");
        assert!(service.pin(vec![1], m).await.is_none());
        task.abort();
    }
}
