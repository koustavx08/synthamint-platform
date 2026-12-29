# Run and release SynthaMint

The Rust service runs alongside the Vite frontend. Solidity remains on Avalanche Fuji. The Node collaboration service still supports the default Socket.IO client. Keep the last working frontend, server revisions, environment settings and database restore point for every rollout.

## Local verification

Use stable Rust with rustfmt and Clippy, cargo-audit, Node 24, npm, Chrome and a disposable PostgreSQL 17 database. From the repository root run the following with `SYNTHA_TEST_DATABASE_URL` set to the disposable database. Tests apply migrations and create temporary schemas. Never use a production database for tests.

```sh
npm install
cargo fmt --all --check
cargo clippy --workspace --locked --all-targets -- -D warnings
cargo test --workspace --locked
cargo test --workspace --locked -- --ignored --test-threads=1
cargo build --workspace --locked
cargo audit
node scripts/test-release.mjs
node scripts/test-rust-blend.mjs
node scripts/test-media.mjs
node scripts/test-rust-sessions.mjs
node scripts/test-collab-ui.mjs
node scripts/test-gallery.mjs
npx tsc --noEmit -p tsconfig.app.json
npm run build
```

The release test uses port 31497. Browser tests use 5189 and 5191. They exercise Chrome with ephemeral test wallets and fixture responses. CI also builds the frontend with all Rust flags enabled. See [migration evidence](rust-migration.md) for baseline dependency risks. Review npm advisories separately and track the transitive Rust maintenance warning for paste.

## Configure a staging environment

1. Create an isolated staging database or a [Neon branch](https://neon.com/docs/introduction/branching). Verify the project, branch and database in the dashboard before using a connection string. Use an empty database or sanitized data. Prepare a restore point and rehearse recovery on a separate branch before production.
2. Set `SYNTHA_COLLAB_DATABASE_URL` for a migration job with the direct PostgreSQL endpoint, a schema owner and TLS with `sslmode=verify-full`. Run `cargo run --locked -p collaboration --bin migrate-collaboration`. The same binary ships in the image. Check SQLx migration versions 1 through 4. Repeat against the intended release database only after review.
3. Use a separate runtime role with database CONNECT, schema USAGE and SELECT, INSERT, UPDATE and DELETE on the six application tables prefixed `synthamint_`. Use the [pooled endpoint](https://neon.com/docs/connect/connection-pooling) for runtime traffic with full TLS verification. Allow five SQLx connections per replica. Set `SYNTHA_COLLAB_AUDIENCE` to the exact public host including any nondefault port. Never expose database credentials to Vite.
4. Run `cargo run --locked -p synthamint-api` and `npm run dev` separately. Vite proxies same-origin API and WebSocket traffic to 127.0.0.1 on port 3100. Start in preview mode with two test wallets. Keep production secrets out of development.

## Activate in stages

| Browser build switch set to true | Server requirements and checks |
| --- | --- |
| VITE_RUST_BLEND | Stateless API. Compare the four strategies with the existing client. |
| VITE_RUST_COLLAB | PostgreSQL and audience. Use SYNTHA_COLLAB_PREVIEW=true only for [preview tests](collaboration.md). |
| VITE_RUST_AI | Database, one server AI provider (Cloudflare or OpenAI) and authenticated gateway. Disable preview for actual shared generation. |
| VITE_RUST_STORAGE | SYNTHA_PINATA_JWT and authenticated gateway. Use Rust AI for data URLs. Review [generation and storage](rust-services.md). |
| VITE_RUST_FUJI | SYNTHA_FUJI=true. Check code identity and live mintPrice before enabling wallet prompts. |
| VITE_RUST_INDEX | SYNTHA_INDEX=true, Fuji and PostgreSQL. Wait for a reconciled [gallery response](fuji.md). |

The full collaboration flow requires all services. Set `SYNTHA_GATEWAY_TOKEN` to a fresh high-entropy value of at least 32 characters on the API and trusted proxy. The production proxy must authenticate users, enforce quotas and strip spoofed gateway headers before injecting its own. Disable body, query credential and authorization logging. Restrict browser origins, support WSS upgrades and allow provider requests at least 105 seconds. Enforce route-specific payload and connection limits. For local testing only, the loopback Vite proxy can inject a development gateway token from the process environment. Keep all provider keys out of frontend builds. Rotate previously exposed secrets.

## Container and probes

```sh
docker build -t synthamint:ci .
docker run --rm -e SYNTHA_COLLAB_DATABASE_URL synthamint:ci migrate-collaboration
docker run --rm --read-only --cap-drop=ALL -p 127.0.0.1:3100:3100 -e SYNTHA_COLLAB_DATABASE_URL -e SYNTHA_COLLAB_AUDIENCE synthamint:ci
```

Switch to the runtime database role before the second run. Inject additional server variables through the platform secret store. The container runs as UID 65532. On Linux with host networking, `node scripts/test-release.mjs --docker` tests migration, startup, rollback and reactivation against the test database. CI does this without publishing an image. Promote the reviewed image by digest, start one replica behind the proxy and verify before scaling.

- GET `/health` is process liveness. GET `/ready` probes the configured database and returns 503 on failure. Both return 200 in stateless mode.
- Protect `/api/v1/*` behind the same origin as the app. Check a challenge, WebSocket reconnect, job result isolation and gallery freshness separately. OpenAPI currently covers the blend endpoint. The linked guides document the other routes.
- Monitor 401, 403, 429 and 5xx rates, SQLx wait time, generation latency, expired jobs and index lag. Drain WebSockets before stopping replicas. Keep capacity for ongoing jobs through the provider timeout.

## Rollback and outstanding gates

Stop new paid requests, drain sessions and record any submitted transaction hashes. Revert the frontend to its previous build before removing server capabilities. For individual flags rebuild with the affected switch off, keeping dependent services available until old tabs drain. Restore the previous backend image and proxy settings. Keep the additive database tables and migration history intact. Never resubmit a pending transaction, repeat a paid generation or unpin content as an automatic rollback step.

Provider fixtures cannot establish account entitlement. Before public cutover validate a consented live image and story, public pinning, a separately authorized wallet transaction and receipt, and recovery on the target Neon branch. Confirm the gateway and TLS configuration. There is no automatic conversion between Socket.IO and native WebSocket sessions. Retire Node only after review, a rollback window and evidence of zero remaining callers.
