//! Index ERC-721 mints, never infer ownership from the initial recipient.
use super::*;
use sqlx::{PgConnection, PgPool};

const DB: &str = "Fuji index storage unavailable";
const ANCHOR: u64 = 63489367;
const FIRST_MINTS: [u64; 2] = [43158427, 43163477];

#[derive(Debug, PartialEq, Clone, sqlx::FromRow)]
struct Checkpoint {
    height: i64,
    block_hash: String,
    supply: i64,
}

#[derive(Debug, Clone)]
struct Mint {
    tx: B256,
    index: i64,
    height: i64,
    token: i64,
    uri: Option<String>,
}

fn number(v: &Value) -> Result<i64> {
    quantity(v)?.try_into().map_err(|_| "out of range")
}

fn decode(log: &Value, first: u64, last: u64) -> Result<Mint> {
    let event: Log = serde_json::from_value(log.clone()).map_err(|_| "bad log")?;
    let height = number(&log["blockNumber"])?;
    if event.address != CONTRACT
        || event.topics.len() != 4
        || event.topics[0] != TRANSFER
        || event.topics[1] != B256::ZERO
        || event.topics[2] == B256::ZERO
        || log["removed"] != false
        || log["data"] != "0x"
        || !(first..=last).contains(&(height as u64))
    {
        return Err("invalid mint event");
    }
    let token = i64::try_from(U256::from_be_slice(event.topics[3].as_slice()))
        .map_err(|_| "invalid token")?;
    Ok(Mint {
        tx: parse_hash(&log["transactionHash"])?,
        index: number(&log["logIndex"])?,
        height,
        token,
        uri: None,
    })
}

async fn tip(db: &mut PgConnection) -> Result<Option<Checkpoint>> {
    sqlx::query_as("SELECT height, block_hash, supply FROM synthamint_fuji_ranges ORDER BY height DESC LIMIT 1")
        .fetch_optional(db).await.map_err(|_|DB)
}

// Compare-and-swap also serializes cold starts. Never hold a lock during RPC.
async fn commit(
    db: &PgPool,
    expected: Option<&Checkpoint>,
    next: Option<&Checkpoint>,
    events: &[Mint],
) -> Result<()> {
    let mut tx = db.begin().await.map_err(|_| DB)?;
    sqlx::query("SELECT pg_advisory_xact_lock(4311381)")
        .execute(&mut *tx)
        .await
        .map_err(|_| DB)?;
    let current = tip(&mut tx).await?;
    if current.as_ref() != expected {
        if next.is_some() && current.as_ref() == next {
            return Ok(());
        }
        return Err("cursor already advanced");
    }
    if let Some(end) = next {
        let prior = expected.map_or(0, |p| p.supply);
        if expected.is_some_and(|p| p.height >= end.height)
            || end.supply - prior != events.len() as i64
            || events.iter().enumerate().any(|(i, m)| {
                m.token != prior + i as i64 + 1
                    || m.height > end.height
                    || expected.is_some_and(|p| m.height <= p.height)
            })
        {
            return Err("mint events disagree with supply");
        }
        sqlx::query(
            "INSERT INTO synthamint_fuji_ranges(height,block_hash,supply) VALUES ($1,$2,$3)",
        )
        .bind(end.height)
        .bind(&end.block_hash)
        .bind(end.supply)
        .execute(&mut *tx)
        .await
        .map_err(|_| DB)?;
        for m in events {
            sqlx::query("INSERT INTO synthamint_fuji_mints(tx_hash,log_index,height,checkpoint,token_id,metadata_uri) VALUES ($1,$2,$3,$4,$5,$6)")
                .bind(m.tx.to_string()).bind(m.index).bind(m.height).bind(end.height).bind(m.token).bind(&m.uri)
                .execute(&mut *tx).await.map_err(|_|DB)?;
        }
    } else if let Some(orphan) = expected {
        sqlx::query("DELETE FROM synthamint_fuji_ranges WHERE height=$1")
            .bind(orphan.height)
            .execute(&mut *tx)
            .await
            .map_err(|_| DB)?;
    }
    tx.commit().await.map_err(|_| DB)
}

impl Fuji {
    async fn mints(&self, first: u64, last: u64) -> Result<Vec<Mint>> {
        let logs = self
            .rpc(
                "eth_getLogs",
                json!([{
                  "address":CONTRACT,"topics":[TRANSFER,B256::ZERO],
                  "fromBlock":format!("0x{first:x}"),"toBlock":format!("0x{last:x}")
                }]),
            )
            .await?;
        let mut result = Vec::new();
        for log in logs.as_array().ok_or("invalid logs")? {
            let m = decode(log, first, last)?;
            if parse_hash(&log["blockHash"])? != self.block_hash(m.height as u64).await? {
                return Err("orphaned mint");
            }
            result.push(m);
        }
        Ok(result)
    }

    /// Process one bounded range. Only expose results when this returns true.
    pub async fn sync(&self, db: &PgPool) -> Result<bool> {
        let safe = self
            .verify()
            .await?
            .checked_sub(6)
            .filter(|h| *h >= ANCHOR)
            .ok_or("Fuji behind anchor")?;
        let prior = tip(&mut *db.acquire().await.map_err(|_| DB)?).await?;
        let end = if let Some(p) = &prior {
            let n = p.height as u64;
            if n > safe {
                return Err("RPC behind checkpoint");
            }
            if self.block_hash(n).await?.to_string() != p.block_hash {
                commit(db, Some(p), None, &[]).await?;
                return Ok(false);
            }
            if n == safe {
                return Ok(true);
            }
            (n + 100).min(safe)
        } else {
            // Fast start only while the two historical mints still account for all supply.
            if self.call(totalSupplyCall {}, safe).await? == U256::from(2) {
                safe
            } else {
                ANCHOR
            }
        };
        let hash = self.block_hash(end).await?;
        let supply = i64::try_from(self.call(totalSupplyCall {}, end).await?)
            .map_err(|_| "invalid supply")?;
        let mut events = if let Some(p) = &prior {
            self.mints(p.height as u64 + 1, end).await?
        } else {
            let mut historical = Vec::new();
            for n in FIRST_MINTS {
                historical.extend(self.mints(n, n).await?)
            }
            historical
        };
        events.sort_by_key(|m| (m.height, m.index));
        for event in &mut events {
            let uri = self
                .call(
                    tokenURICall {
                        tokenId: U256::from(event.token as u64),
                    },
                    end,
                )
                .await?;
            event.uri = uri
                .strip_prefix("ipfs://")
                .or_else(|| uri.strip_prefix(storage::GATEWAY))
                .filter(|s| storage::valid_cid(s))
                .map(|_| uri.clone());
        }
        if hash != self.block_hash(end).await? {
            return Err("range changed during indexing");
        }
        let next = Checkpoint {
            height: end as i64,
            block_hash: hash.to_string(),
            supply,
        };
        commit(db, prior.as_ref(), Some(&next), &events).await?;
        Ok(end == safe)
    }
}

pub async fn gallery(db: &PgPool) -> Result<Value> {
    let rows:Vec<(i64,String)>=sqlx::query_as("SELECT token_id, metadata_uri FROM synthamint_fuji_mints WHERE metadata_uri IS NOT NULL ORDER BY token_id DESC LIMIT 100")
      .fetch_all(db).await.map_err(|_|DB)?;
    Ok(json!(
        rows.into_iter()
            .map(|(id, uri)| json!({"tokenId":id.to_string(),"uri":uri}))
            .collect::<Vec<_>>()
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn log() -> Value {
        json!({"address":CONTRACT,"blockNumber":"0x20","topics":[TRANSFER,B256::ZERO,B256::repeat_byte(1),B256::from(U256::from(1))],
            "transactionHash":B256::repeat_byte(2),"logIndex":"0x1","removed":false,"data":"0x"})
    }
    #[test]
    fn only_canonical_mint_events() {
        assert_eq!(decode(&log(), 32, 32).unwrap().token, 1);
        assert!(decode(&log(), 33, 40).is_err());
        let mut event = log();
        event["removed"] = json!(true);
        assert!(decode(&event, 32, 32).is_err());
        let mut event = log();
        event["topics"][1] = json!(B256::repeat_byte(7));
        assert!(decode(&event, 32, 32).is_err());
    }

    #[tokio::test]
    #[ignore = "isolated PostgreSQL"]
    async fn duplicate_restart_and_orphan_replay() {
        use sqlx::postgres::PgConnectOptions;
        let url = std::env::var("SYNTHA_TEST_DATABASE_URL").unwrap();
        let admin = PgPool::connect(&url).await.unwrap();
        // Schema names contain only a fixed prefix and a generated hexadecimal UUID.
        let schema = format!("fuji_{}", collaboration::Uuid::new_v4().simple());
        sqlx::raw_sql(sqlx::AssertSqlSafe(format!("CREATE SCHEMA {schema}")))
            .execute(&admin)
            .await
            .unwrap();
        let options = url
            .parse::<PgConnectOptions>()
            .unwrap()
            .options([("search_path", schema.as_str())]);
        let db = PgPool::connect_with(options.clone()).await.unwrap();
        collaboration::MIGRATOR.run(&db).await.unwrap();
        let mut m = decode(&log(), 32, 32).unwrap();
        let a = Checkpoint {
            height: 33,
            block_hash: "first".into(),
            supply: 1,
        };
        for _ in 0..2 {
            commit(&db, None, Some(&a), std::slice::from_ref(&m))
                .await
                .unwrap();
        }
        db.close().await;
        let db = PgPool::connect_with(options).await.unwrap();
        assert_eq!(
            tip(&mut db.acquire().await.unwrap())
                .await
                .unwrap()
                .as_ref(),
            Some(&a)
        );
        let mut b = Checkpoint {
            height: 34,
            block_hash: "fork".into(),
            supply: 2,
        };
        assert!(commit(&db, Some(&a), Some(&b), &[]).await.is_err());
        m.token = 2;
        m.height = 34;
        m.uri = Some("ipfs://fixture".into());
        // Reusing a log key must roll back both inserts.
        assert!(
            commit(&db, Some(&a), Some(&b), std::slice::from_ref(&m))
                .await
                .is_err()
        );
        m.index = 2;
        commit(&db, Some(&a), Some(&b), std::slice::from_ref(&m))
            .await
            .unwrap();
        assert_eq!(gallery(&db).await.unwrap()[0]["tokenId"], "2");
        assert!(commit(&db, Some(&a), None, &[]).await.is_err());
        commit(&db, Some(&b), None, &[]).await.unwrap();
        assert_eq!(gallery(&db).await.unwrap(), json!([]));
        b.block_hash = "replacement".into();
        m.uri = Some("ipfs://replacement".into());
        commit(&db, Some(&a), Some(&b), &[m]).await.unwrap();
        assert_eq!(gallery(&db).await.unwrap()[0]["uri"], "ipfs://replacement");
        db.close().await;
        sqlx::raw_sql(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
            .execute(&admin)
            .await
            .unwrap();
    }
}
