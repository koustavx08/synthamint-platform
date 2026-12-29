//! Persistent two-participant collaboration sessions.
mod session;
pub use session::{Action, Outcome, Role, Session, Status};

pub use alloy_primitives::{Address, Signature};
use serde::Serialize;
use sha2::{Digest, Sha256};
use sqlx::{PgPool, Postgres, Transaction, postgres::PgPoolOptions, types::Json};
use std::time::Duration;
pub use uuid::Uuid;

pub static MIGRATOR: sqlx::migrate::Migrator = sqlx::migrate!();

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("invalid input")]
    Invalid,
    #[error("invalid or expired credential")]
    Unauthorized,
    #[error("stale revision or invalid transition")]
    Conflict,
    #[error("session store unavailable")]
    Database(#[from] sqlx::Error),
}

#[derive(Clone)]
pub struct Store {
    pool: PgPool,
    audience: String,
}

#[derive(Serialize)]
pub struct Challenge {
    pub id: Uuid,
    pub message: String,
}

#[derive(Serialize)]
pub struct Grant {
    pub token: Uuid,
    pub role: Role,
    pub session: Session,
}

fn digest(token: Uuid) -> Vec<u8> {
    Sha256::digest(token.as_bytes()).to_vec()
}

impl Store {
    pub fn pool(&self) -> &PgPool {
        &self.pool
    }
    pub async fn connect(url: &str, audience: String) -> Result<Self, Error> {
        if audience.is_empty() || audience.len() > 255 || audience.chars().any(char::is_whitespace)
        {
            return Err(Error::Invalid);
        }
        let pool = PgPoolOptions::new()
            .max_connections(5)
            .acquire_timeout(Duration::from_secs(5))
            .connect(url)
            .await?;
        // Fail at startup on an unmigrated database. DDL needs an explicit operator action.
        sqlx::query("SELECT generation_started FROM synthamint_sessions, synthamint_challenges, synthamint_jobs, synthamint_mint_pins LIMIT 0")
            .execute(&pool)
            .await?;
        Ok(Self { pool, audience })
    }

    fn message(&self, id: Uuid, wallet: Address, join_id: Option<Uuid>) -> String {
        let action = join_id
            .map(|s| format!("Join session {s}"))
            .unwrap_or_else(|| "Create a session".into());
        format!(
            "SynthaMint collaboration at {}\n{action}\nWallet: {wallet}\nNonce: {id}\nValid for five minutes. This signature does not authorize a transaction.",
            self.audience
        )
    }

    pub async fn challenge(
        &self,
        wallet: Address,
        join_id: Option<Uuid>,
    ) -> Result<Challenge, Error> {
        if wallet == Address::ZERO {
            return Err(Error::Invalid);
        }
        let id = Uuid::new_v4();
        sqlx::query("INSERT INTO synthamint_challenges (id,wallet,join_id) VALUES ($1,$2,$3)")
            .bind(id)
            .bind(wallet.as_slice())
            .bind(join_id)
            .execute(&self.pool)
            .await?;
        Ok(Challenge {
            id,
            message: self.message(id, wallet, join_id),
        })
    }

    pub async fn enter(&self, id: Uuid, signature: Signature) -> Result<Grant, Error> {
        let mut tx = self.pool.begin().await?;
        let (bytes, join_id): (Vec<u8>, Option<Uuid>) = sqlx::query_as(
            "DELETE FROM synthamint_challenges
             WHERE id = $1 AND expires_at > clock_timestamp()
             RETURNING wallet, join_id",
        )
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(Error::Unauthorized)?;
        let wallet = Address::from_slice(&bytes);
        let recovered = signature
            .recover_address_from_msg(self.message(id, wallet, join_id))
            .map_err(|_| Error::Unauthorized)?;
        if recovered != wallet {
            return Err(Error::Unauthorized);
        }
        let token = Uuid::new_v4();
        let (session, role) = if let Some(session_id) = join_id {
            let (mut session, _) = Self::locked(&mut tx, session_id, None).await?;
            session.join(wallet)?;
            Self::save(&mut tx, &mut session, Some(token)).await?;
            (session, Role::Guest)
        } else {
            let session = Session::new(Uuid::new_v4(), wallet);
            sqlx::query(
                "INSERT INTO synthamint_sessions (id,host_digest,snapshot,expires_at)
                 VALUES ($1, $2, $3, clock_timestamp() + interval '2 hours')",
            )
            .bind(session.id)
            .bind(digest(token))
            .bind(Json(&session))
            .execute(&mut *tx)
            .await?;
            (session, Role::Host)
        };
        tx.commit().await?;
        Ok(Grant {
            token,
            role,
            session,
        })
    }

    pub async fn resume(&self, id: Uuid, token: Uuid) -> Result<(Session, Role), Error> {
        let (Json(session), host): (Json<Session>, bool) = sqlx::query_as(
            "SELECT snapshot,host_digest=$2 FROM synthamint_sessions
             WHERE id = $1 AND expires_at > clock_timestamp()
               AND (host_digest = $2 OR guest_digest = $2)",
        )
        .bind(id)
        .bind(digest(token))
        .fetch_optional(&self.pool)
        .await?
        .ok_or(Error::Unauthorized)?;
        Ok((session, if host { Role::Host } else { Role::Guest }))
    }

    // All writers take the same row lock. The snapshot read after waiting is the one
    // checked for the expected revision, including when other API instances write.
    async fn locked(
        tx: &mut Transaction<'_, Postgres>,
        id: Uuid,
        token: Option<Uuid>,
    ) -> Result<(Session, bool), Error> {
        let (Json(session), host): (Json<Session>, bool) = sqlx::query_as(
            "SELECT snapshot,COALESCE(host_digest=$2,false) FROM synthamint_sessions
             WHERE id = $1 AND expires_at > clock_timestamp()
               AND ($2::bytea IS NULL OR host_digest = $2 OR guest_digest = $2)
             FOR UPDATE",
        )
        .bind(id)
        .bind(token.map(digest))
        .fetch_optional(&mut **tx)
        .await?
        .ok_or(Error::Unauthorized)?;
        Ok((session, host))
    }

    async fn save(
        tx: &mut Transaction<'_, Postgres>,
        session: &mut Session,
        guest: Option<Uuid>,
    ) -> Result<(), Error> {
        session.revision += 1;
        let updated = sqlx::query(
            "UPDATE synthamint_sessions
             SET snapshot = $2, guest_digest = COALESCE($3, guest_digest),
                 generation_started = CASE WHEN $2->>'status' = 'generating' THEN clock_timestamp() END,
                 expires_at = clock_timestamp() +
                     CASE WHEN $4 THEN interval '5 minutes' ELSE interval '2 hours' END
             WHERE id = $1 AND expires_at > clock_timestamp()",
        )
        .bind(session.id)
        .bind(Json(&*session))
        .bind(guest.map(digest))
        .bind(session.status == Status::Completed)
        .execute(&mut **tx)
        .await?;
        if updated.rows_affected() != 1 {
            return Err(Error::Unauthorized);
        }
        Ok(())
    }

    pub async fn act(
        &self,
        id: Uuid,
        token: Uuid,
        revision: u64,
        action: Action,
    ) -> Result<Session, Error> {
        self.mutate(id, token, revision, action, false).await
    }

    /// Create a non-mintable preview in the same transaction as the generate request.
    pub async fn preview(&self, id: Uuid, token: Uuid, revision: u64) -> Result<Session, Error> {
        self.mutate(id, token, revision, Action::Generate, true)
            .await
    }

    async fn mutate(
        &self,
        id: Uuid,
        token: Uuid,
        revision: u64,
        action: Action,
        preview: bool,
    ) -> Result<Session, Error> {
        let mut tx = self.pool.begin().await?;
        let (mut session, host) = Self::locked(&mut tx, id, Some(token)).await?;
        if session.revision != revision {
            return Err(Error::Conflict);
        }
        session.apply(if host { Role::Host } else { Role::Guest }, action)?;
        if preview {
            session.finish(Outcome::ImageReady(Uuid::new_v4()))?;
            session.is_preview = true;
        }
        Self::save(&mut tx, &mut session, None).await?;
        tx.commit().await?;
        Ok(session)
    }

    pub fn audience(&self) -> &str {
        &self.audience
    }

    /// Only local workers may submit outcomes. Never accept these from the client.
    pub async fn record(
        &self,
        id: Uuid,
        revision: u64,
        outcome: Outcome,
    ) -> Result<Session, Error> {
        let mut tx = self.pool.begin().await?;
        let (mut session, _) = Self::locked(&mut tx, id, None).await?;
        if session.revision != revision {
            return Err(Error::Conflict);
        }
        session.finish(outcome)?;
        Self::save(&mut tx, &mut session, None).await?;
        tx.commit().await?;
        Ok(session)
    }

    pub async fn prune(&self) -> Result<(), Error> {
        for statement in [
            "UPDATE synthamint_sessions SET generation_started=NULL,
              snapshot = snapshot || jsonb_build_object('status','prompting','revision',(snapshot->>'revision')::bigint+1)
              WHERE generation_started < now()-interval '2 minutes' AND snapshot->>'status'='generating'",
            "UPDATE synthamint_jobs SET status='failed' WHERE status='pending' AND created_at<now()-interval '2 minutes'",
            "DELETE FROM synthamint_jobs WHERE created_at<now()-interval '24 hours'",
            "DELETE FROM synthamint_challenges WHERE expires_at<=clock_timestamp()",
            "DELETE FROM synthamint_sessions WHERE expires_at<=clock_timestamp()",
        ] {
            sqlx::query(statement).execute(&self.pool).await?;
        }
        Ok(())
    }
}
