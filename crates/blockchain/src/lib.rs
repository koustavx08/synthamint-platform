//! Read-only Fuji JSON-RPC with Alloy ABI decoding. No signer or send methods.
pub mod index;
pub use alloy_primitives::{Address, B256, U256};
use alloy_primitives::{address, b256, hex, keccak256};
use alloy_sol_types::{SolCall, sol};
use reqwest::{Client, redirect::Policy};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::time::Duration;

pub const CONTRACT: Address = address!("75123e5ff2efb0eca8b8dabe532c0f4844bba439");
pub const CODE_HASH: B256 =
    b256!("ecbbdafac2ab2e3ee62cded34abc10b7a4e86b18c3c42833e2f5d17837dd4bf9");
pub const DEPLOYMENT: u64 = 43158416;
pub const TRANSFER: B256 =
    b256!("ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef");
pub type Result<T> = std::result::Result<T, &'static str>;
sol! {
 function mintPrice() external view returns(uint256);
 function totalSupply() external view returns(uint256);
 function tokenURI(uint256 tokenId) external view returns(string);
 function mintNFT(address to,string prompt,string metadataURI) external payable returns(uint256);
 function mintCollaborativeNFT(address host,address guest,string hostPrompt,string guestPrompt,string metadataURI) external payable returns(uint256);
}

#[derive(Clone)]
pub struct Fuji {
    client: Client,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Quote {
    chain_id: u64,
    address: Address,
    code_hash: B256,
    pub price_wei: String,
    block: u64,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
struct Receipt {
    transaction_hash: B256,
    to: Option<Address>,
    status: String,
    block_number: String,
    block_hash: B256,
    logs: Vec<Log>,
}
#[derive(Deserialize, Debug)]
struct Log {
    address: Address,
    topics: Vec<B256>,
}

fn identity(chain: u64, hash: B256) -> Result<()> {
    if chain != 43113 || hash != CODE_HASH {
        return Err("unrecognized Fuji deployment");
    }
    Ok(())
}
fn quantity(value: &Value) -> Result<u64> {
    let s = value
        .as_str()
        .and_then(|s| s.strip_prefix("0x"))
        .ok_or("invalid RPC quantity")?;
    u64::from_str_radix(s, 16).map_err(|_| "invalid RPC quantity")
}
pub fn parse_hash(value: &Value) -> Result<B256> {
    serde_json::from_value(value.clone()).map_err(|_| "invalid transaction or block hash")
}
fn bytes(value: &Value) -> Result<Vec<u8>> {
    hex::decode(value.as_str().ok_or("expected hex")?).map_err(|_| "invalid bytes")
}
impl Fuji {
    pub fn new() -> Result<Self> {
        let client = Client::builder()
            .timeout(Duration::from_secs(12))
            .connect_timeout(Duration::from_secs(4))
            .redirect(Policy::none())
            .build()
            .map_err(|_| "RPC client unavailable")?;
        Ok(Self { client })
    }
    async fn rpc(&self, method: &'static str, params: Value) -> Result<Value> {
        let mut res = self
            .client
            .post("https://api.avax-test.network/ext/bc/C/rpc")
            .json(&json!({"jsonrpc":"2.0","id":1,"method":method,"params":params}))
            .send()
            .await
            .map_err(|_| "Fuji connection failed")?;
        if !res.status().is_success() {
            return Err("Fuji request rejected");
        }
        let mut buf = Vec::new();
        while let Some(chunk) = res.chunk().await.map_err(|_| "Fuji read failed")? {
            if buf.len() + chunk.len() > 4 << 20 {
                return Err("oversized RPC result");
            }
            buf.extend_from_slice(&chunk)
        }
        let mut data: Value = serde_json::from_slice(&buf).map_err(|_| "invalid RPC JSON")?;
        if data["id"] != 1 || data.get("error").is_some() || data.get("result").is_none() {
            return Err("Fuji RPC error");
        }
        Ok(data["result"].take())
    }
    pub async fn verify(&self) -> Result<u64> {
        let (chain, head) = tokio::try_join!(
            self.rpc("eth_chainId", json!([])),
            self.rpc("eth_blockNumber", json!([]))
        )?;
        let height = quantity(&head)?;
        let code = self.rpc("eth_getCode", json!([CONTRACT, head])).await?;
        identity(quantity(&chain)?, keccak256(bytes(&code)?))?;
        Ok(height)
    }
    async fn call<C: SolCall>(&self, call: C, height: u64) -> Result<C::Return> {
        let answer=self.rpc("eth_call",json!([{"to":CONTRACT,"data":hex::encode_prefixed(call.abi_encode())},format!("0x{height:x}")])).await?;
        C::abi_decode_returns_validate(&bytes(&answer)?).map_err(|_| "invalid ABI return")
    }
    pub async fn quote(&self) -> Result<Quote> {
        let block = self.verify().await?;
        let price = self.call(mintPriceCall {}, block).await?;
        Ok(Quote {
            chain_id: 43113,
            address: CONTRACT,
            code_hash: CODE_HASH,
            price_wei: price.to_string(),
            block,
        })
    }
    pub async fn block_hash(&self, n: u64) -> Result<B256> {
        let b = self
            .rpc("eth_getBlockByNumber", json!([format!("0x{n:x}"), false]))
            .await?;
        if quantity(&b["number"])? != n {
            return Err("wrong block");
        }
        parse_hash(&b["hash"])
    }
    pub async fn transaction(&self, hash: B256) -> Result<Value> {
        self.verify().await?;
        let value = self.rpc("eth_getTransactionReceipt", json!([hash])).await?;
        if value.is_null() {
            return Ok(json!({"status":"pending-or-unknown","hash":hash}));
        }
        let receipt: Receipt = serde_json::from_value(value).map_err(|_| "invalid receipt")?;
        if receipt.transaction_hash != hash || receipt.to != Some(CONTRACT) {
            return Err("wrong receipt");
        }
        let block = quantity(&json!(receipt.block_number))?;
        if self.block_hash(block).await? != receipt.block_hash {
            return Err("orphaned receipt");
        }
        if receipt.status == "0x0" {
            return Ok(json!({"status":"failed","hash":hash}));
        }
        if receipt.status != "0x1" {
            return Err("invalid receipt status");
        }
        let token = receipt
            .logs
            .iter()
            .find(|log| {
                log.address == CONTRACT
                    && log.topics.len() == 4
                    && log.topics[0] == TRANSFER
                    && log.topics[1] == B256::ZERO
            })
            .map(|log| U256::from_be_slice(log.topics[3].as_slice()).to_string());
        Ok(json!({"status":"confirmed","hash":hash,"block":block,"tokenId":token}))
    }

    pub async fn collaborative_receipt(
        &self,
        hash: B256,
        host: Address,
        guest: Address,
        prompt: &str,
        second: &str,
        uri: &str,
    ) -> Result<()> {
        let receipt = self.transaction(hash).await?;
        if receipt["status"] != "confirmed" || !receipt["tokenId"].is_string() {
            return Err("mint not confirmed");
        }
        let tx = self.rpc("eth_getTransactionByHash", json!([hash])).await?;
        let call = mintCollaborativeNFTCall {
            host,
            guest,
            hostPrompt: prompt.into(),
            guestPrompt: second.into(),
            metadataURI: uri.into(),
        };
        Self::match_call(tx, hash, call)
    }

    fn match_call(tx: Value, hash: B256, call: mintCollaborativeNFTCall) -> Result<()> {
        if tx["from"] != json!(call.host)
            || tx["to"] != json!(CONTRACT)
            || parse_hash(&tx["hash"])? != hash
            || bytes(&tx["input"])? != call.abi_encode()
        {
            return Err("mint does not match approved session");
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn approval_requires_exact_calldata_and_host() {
        let hash = B256::repeat_byte(5);
        let call = mintCollaborativeNFTCall {
            host: Address::repeat_byte(1),
            guest: Address::repeat_byte(2),
            hostPrompt: "first".into(),
            guestPrompt: "second".into(),
            metadataURI: "ipfs://example".into(),
        };
        let tx = json!({"from":call.host,"to":CONTRACT,"hash":hash,"input":hex::encode_prefixed(call.abi_encode())});
        assert!(Fuji::match_call(tx.clone(), hash, call.clone()).is_ok());
        for field in ["from", "to", "hash", "input"] {
            let mut forged = tx.clone();
            forged[field] = json!("0x00");
            assert!(Fuji::match_call(forged, hash, call.clone()).is_err());
        }
        let mut changed = call;
        changed.guestPrompt.push('!');
        assert!(Fuji::match_call(tx, hash, changed).is_err());
    }
    #[test]
    fn deploy_guard_and_abi() {
        assert!(identity(43113, CODE_HASH).is_ok());
        assert!(identity(43114, CODE_HASH).is_err());
        assert!(identity(43113, B256::ZERO).is_err());
        assert_eq!(hex::encode(mintNFTCall::SELECTOR), "a3ee38ae");
        assert_eq!(hex::encode(mintCollaborativeNFTCall::SELECTOR), "c2a47133");
        assert_eq!(hex::encode(mintPriceCall::SELECTOR), "6817c76c");
        assert!(mintPriceCall::abi_decode_returns_validate(&[0; 16]).is_err());
        assert_eq!(quantity(&json!("0xa869")), Ok(43113));
    }
}
