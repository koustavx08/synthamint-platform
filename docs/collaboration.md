# Persistent collaboration sessions

Issue #18 adds PostgreSQL session storage and an opt-in HTTP API. Existing clients keep using Socket.IO. The HTTP routes support wallet authentication, reconnects and coordinated edits. Realtime delivery and UI integration are tracked in #19.

## Local setup

Start PostgreSQL 17 and create an empty development database. Use a dedicated database or Neon branch for this project. The commands below read process environment variables. The Rust binaries do not read Vite environment files.

1. Set `SYNTHA_COLLAB_DATABASE_URL` to the PostgreSQL connection string. For Neon migrations, use the direct connection with TLS and server identity verification (`sslmode=verify-full`). Keep credentials out of frontend variables and shell history.
2. Run `cargo run --locked -p collaboration --bin migrate-collaboration` once per database version. SQLx records migration checksums. Schema changes are never applied by the API.
3. For the API, use a role with SELECT, INSERT, UPDATE and DELETE on the two `synthamint_` tables. Set `SYNTHA_COLLAB_AUDIENCE` to a stable hostname that identifies this app. The signature covers it. Use the same value on all replicas of the same environment.
4. Run `cargo run --locked -p synthamint-api`. The API verifies database connectivity and table presence before binding. It uses up to five PostgreSQL connections per replica.
5. Keep the service on loopback for development. Before exposing it, enforce TLS and rate limits at the ingress, particularly on challenge issuance. Exclude authorization headers, signatures, invite links and prompt bodies from logs. The server accepts Ethereum EOA personal signatures. Contract wallet verification is outside this slice.

To roll back, unset both collaboration variables and restart the API. The collaboration endpoints disappear. The existing health, OpenAPI and blend routes continue to work. Stored sessions remain in PostgreSQL and expiry checks resume when the service is re-enabled.

## Wire contract

Use the prefix `/api/v1/collaboration` and JSON request bodies. Response caching is disabled. The current generated OpenAPI document covers the blend operation. These opt-in routes have the following contract.

| Request | Input and result |
| --- | --- |
| POST `/challenges` | Send `{"wallet":"0x…"}` to create a session or include `"joinId":"<session UUID>"` to join. The UUID doubles as a private invitation. The response contains `id` and the exact `message` for the wallet to sign. |
| POST `/sessions` | Send `{"challengeId":"<id>","signature":"0x…"}` after signing the message with Viem `signMessage`. Returns `{token, role, session}`. A successful redemption consumes the challenge. Share only the session ID with the guest. |
| GET `/sessions/{id}` | Send `Authorization: Bearer <token>`. Returns `{role, session}` for that participant, including the current revision. Use this to reconnect or recover from a conflict. |
| POST `/sessions/{id}/actions` | Supply the same authorization header and `{"revision":1,"action":{"type":"prompt","prompt":"midnight sky"}}`. Returns the updated snapshot with a new revision. |

Credentials grant access only to one participant in one session. They are returned once and stored as SHA-256 digests. A lost token cannot be recovered from a public wallet address. Missing or expired credentials return 401. A stale revision, occupied seat or invalid transition returns 409. Invalid actions return 422. A database outage returns 503. Refresh after a conflict and re-evaluate the edit before resubmitting.

## Transitions

- The host starts in `waiting`. The first distinct wallet to join atomically claims the guest seat and moves the session to `prompting`. Both participants can update their own prompt and shared blend settings. For example, send `{"type":"blending","strategy":"weighted","weights":[0.7,0.3]}`.
- The explicit `{"type":"generate"}` action requires two valid prompts. This avoids triggering an image request on the first keystroke. It records `generating` only. The future AI worker must call `Store::record` with the exact revision and an owned image ID or failure. No provider is invoked in #18.
- An image moves the session to `approving`. Each participant can submit `{"type":"approval","approved":true}` once. A rejection clears the image and both votes. Two approvals move the session to `minting`.
- Only trusted code can record a confirmed mint. Chain verification is tracked in #22. Clients cannot supply a completion hash or image result through these routes. Do not enable end-user generation until the worker and verification paths are connected.
- Updates lock the session row for the duration of the transaction. Each successful mutation increments its revision. Challenges expire in five minutes, sessions two hours after the last write, and completed sessions after five minutes. Expired credentials stop working before the five-minute cleanup task deletes the data.

## Tests

Set `SYNTHA_TEST_DATABASE_URL` to an **isolated, disposable** PostgreSQL database. Tests migrate it and run expiry cleanup. They never fall back to a generic `DATABASE_URL`. Run from the workspace root with npm dependencies installed.

```sh
cargo build --locked --workspace
cargo test --locked --workspace
cargo test --locked -p collaboration --test postgres -- --ignored --test-threads=1
node scripts/test-rust-sessions.mjs
```

The database tests exercise independent connection pools and conflicting writes. The Node test uses random in-memory wallets and restarts the compiled API. No chain access or funds are required.
