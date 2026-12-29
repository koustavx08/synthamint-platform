# Rust migration

## Implementation tracker

The [release guide](release.md) records the service configuration, test commands and remaining rollout gates. Each linked pull request includes its evidence. All browser switches default to off while the existing integrations remain in use.

| Issue | Implementation | Pull request |
| --- | --- | --- |
| #17 | Audit, workspace and prompt blending | [#25](https://github.com/koustavx08/synthamint-platform/pull/25) |
| #18 | Signed sessions and PostgreSQL store | [#26](https://github.com/koustavx08/synthamint-platform/pull/26) |
| #19 | Native WebSocket client and reconnects | [#27](https://github.com/koustavx08/synthamint-platform/pull/27) |
| #20 | Server-side story, image and scoped job results | [#28](https://github.com/koustavx08/synthamint-platform/pull/28) |
| #21 | Image processing, validation and IPFS | [#29](https://github.com/koustavx08/synthamint-platform/pull/29) |
| #22 | Fuji identity, wallet simulations and receipts | [#30](https://github.com/koustavx08/synthamint-platform/pull/30) |
| #23 | PostgreSQL mint event index and gallery | [#31](https://github.com/koustavx08/synthamint-platform/pull/31) |
| #24 | Release checks, container and rollback | [Issue and linked PR](https://github.com/koustavx08/synthamint-platform/issues/24) |

## Session persistence and live updates · #18 and #19

See the [collaboration guide](collaboration.md) for the opt-in PostgreSQL store, wallet authentication, native WebSocket client and two-browser tests. The original Socket.IO transport remains the default.

## First slice · #17

This is an opt-in replacement for the two-prompt blend in `AIImageService.generateCollaborativeImage`. React, wallet signing, provider calls, Socket.IO and the Solidity contracts stay in place. No external credentials, database or chain access are needed to run this slice.

1. Install stable Rust with Clippy and rustfmt, Node 24 and npm. Run `npm install` and `cargo build --workspace --locked` from the repository root.
2. Run `cargo run --locked -p synthamint-api`. It listens on `127.0.0.1:3100` by default. Set `SYNTHA_BIND` to change the bind address.
3. Check `GET /health` and `GET /api/v1/openapi.json`. To exercise all strategies without wallets or a provider, run `node scripts/test-rust-blend.mjs`. It starts its own temporary API on loopback and substitutes only the final image call.
4. To use the API from Vite, put `VITE_RUST_BLEND=true` in `.env.local`, then run `npm run dev`. The existing collaboration flow still needs the Socket.IO server. Vite proxies the API to port 3100. For production, configure the equivalent same-origin HTTPS reverse proxy **before** building with the flag. Limit public traffic and disable request body logging at the proxy. The endpoint is stateless and unauthenticated.
5. Roll back by removing the flag and restarting Vite or rebuilding the frontend. The default sends no prompt to Rust. When enabled, a timeout or rejected request fails generation explicitly.

```http
POST /api/v1/blend HTTP/1.1
Content-Type: application/json

{"prompts":["ocean","ink"],"strategy":"weighted","weights":[0.8,0.2]}
```

Returns `{"prompt":"((ocean)) [ink]"}`. The API accepts exactly two nonblank prompts up to 4096 UTF-8 bytes each without NUL. The total JSON limit is 16 KiB. Strategies are `merge`, `fusion` (default), `style-transfer` and `weighted`. Optional weights are two fractions in [0, 1] summing to one within 0.000001. Weighted blending without weights falls back to fusion in the low-level API. The collaborative UI supplies an equal split by default. See the OpenAPI endpoint for error statuses.

## Code audit and acceptance criteria

Baseline `8a85410`. The audit covered the tracked apps, manifests, configuration, contract sources and scripts. It was a source review with targeted runtime probes, not a penetration test or a contract audit. `src/App.tsx` mounts `/`, `/solo-create`, `/collab-create`, `/storymint`, `/gallery` and a catch-all. No route changes are required.

| Issue and source | Observed behavior and risk | Rust target and dependencies | Acceptance gate |
| --- | --- | --- | --- |
| #17 · `src/services/aiImageService.ts`, `vite.config.ts` | String formatting occurs before image generation. Boundary weights affect emphasis. | `domain` and `synthamint-api` with Serde, Axum, Tokio, tracing and utoipa | All four outputs agree with TS, invalid shapes and oversized bodies fail, flag off makes zero requests. |
| #18 depends on #17 · `collab-server/server.js` | A Map holds sessions. Client input controls roles. Disconnect deletes the session. Expiration runs every 30 minutes at two hours of age, or five minutes after completion. | Collaboration domain and SQLx/PostgreSQL with Neon TLS | Two racing joins admit one guest. Reject forged roles, stale versions and invalid transitions. Recover after restart and expire inactive sessions. |
| #19 depends on #18 · `src/services/collabSocket.ts`, `src/components/CollabMode.tsx` | Ack mismatch, mock fallback and local-only image updates undermine synchronization. | Separate versioned Axum WebSocket adapter with typed snapshots | Two browsers agree through reconnect, rejection and retry. Only one generation runs per revision. Preserve the Socket.IO path until reviewed. |
| #20 depends on #17 · `src/services/aiStoryService.ts`, `aiImageService.ts`, `src/components/StoryMint.tsx` | Browser credentials, custom model IDs and local demo fallbacks. StoryMint requests panel images concurrently. | AI adapters using Reqwest with fixed origins and SQLx for job state | No provider secrets in JS. Validate model lists, enforce quotas and deadlines, redact logs, exercise 429, timeout, retry and failed-job recovery. |
| #21 depends on #20 · `src/services/comicLayoutService.ts`, `src/utils/ipfsUtils.ts`, `src/hooks/usePinataConfig.ts`, `src/components/CollabNFTMinter.tsx` | Canvas stretches each panel to size. Pinata keys live in localStorage. Browser fetches an image then pins file and JSON separately. | Media and storage using bounded image decoding and Pinata multipart uploads | Horizontal and vertical output dimensions match. Reject bad MIME, oversized decoded images, unsafe metadata and malformed CIDs. Accept bytes or owned object IDs, never arbitrary fetch URLs. Test partial failure. |
| #22 depends on #17 · `src/config/{contract,wagmi}.ts`, `src/hooks/useNFTMinting.ts`, `CollabNFTMinter.tsx`, `contracts/SynthaMintNFT.sol` | Solo and collaborative calls hardcode 0.01 and 0.02 AVAX. Source checks one mintPrice for both. Collaborative credit does not give two owners to one ERC-721 token. | Read-only Alloy client and client-side Wagmi signing | Verify chain, code hash and ABI independently. Reject mismatches. Read fees before signing and reconcile pending, failed and confirmed receipts. |
| #23 depends on #18 and #22 · `src/hooks/useStoryMint.ts`, `src/components/ComicGallery.tsx` | Fan-out enumeration skips reverts and fetches untrusted token URIs. | Alloy logs and SQLx cursor with block hashes | Replay and reorg tests have no duplicate transfers. Resume after restart, compare with chain data and restrict metadata gateway access. |
| #24 depends on #19, #20, #21 and #23 · `package.json`, `collab-server/render.yaml`, `contracts/hardhat.config.js` | Three npm installation roots. Render runs Node. Hardhat uses Solidity 0.8.24. | CI, container, migration and rollback runbook | Fresh environment passes cross-service tests. Rehearse backup and rollback before removing Node or client credentials. |

## Collaboration wire audit

Socket.IO 4 uses its own messages over Engine.IO polling or WebSocket. A raw WebSocket endpoint cannot receive the existing client. Keep the old server separate and add an explicit transport switch in #19.

| Current client event and arguments | Server reply or broadcast |
| --- | --- |
| `create-session(address, ack)` | Ack includes sessionId and session. The room broadcast `session-created` excludes the creator. The client omits the ack and resolves a random local ID after one second. |
| `join-session(id, address, ack)` | Ack or error, then `user-joined` on success. Without the ack the client can wait indefinitely on failure. |
| `update-prompt(id, prompt, isHost)` | `prompt-updated`. Both nonempty prompts move prompting to generating. |
| `update-blending-strategy(id, strategy, weights)` | `blending-updated`. The serializer omits strategy and weights. |
| `update-generated-image(id, url, revisedPrompt)` | `image-generated` sets approving. The current component sets its own image without emitting this event. |
| `update-approval(id, approved, isHost)` | `approval-updated`. Rejection resets both approvals and image. Two approvals move to minting. |
| `complete-session(id, hash)` | `session-completed`. The serializer omits hash and revised prompt. |
| disconnect | `user-disconnected` with sessionId and role, then deletion. |

The shared snapshot contains id, host, guest, hostPrompt, guestPrompt, generatedImage, hostApproved, guestApproved and status. Do not copy the trust model. Bind roles to authenticated participants and validate each mutation against persisted state.

## Baseline evidence and limitations before migration

- Rust 1.100.0 on Windows MSVC resolved Axum 0.8.9, Tokio 1.55.1, Serde 1.0.230, utoipa 5.5.0 and tracing 0.1.45. Cargo.lock records the tested graph.
- The frontend uses React 18, Vite 5, Wagmi 2 and Viem 2. npm resolves ranges independently of the checked-in Bun lock. A root `npm audit --no-package-lock` reported 11 moderate, 21 high and one critical advisory in that resolution. Triage separately before production. No dependency upgrades in #17.
- Story generation tries Hugging Face models and templates. The code does not implement every provider advertised in the older guide. Image generation attempts Hugging Face, conditional Replicate SDXL, OpenAI DALL-E 3, Stability v1 and a canvas demo. Treat these legacy endpoints and model IDs as unverified. Check [Hugging Face routing](https://huggingface.co/docs/huggingface_hub/main/guides/inference), [Replicate polling](https://replicate.com/docs/reference/how-does-replicate-work/), [Stability API](https://platform.stability.ai/docs/api-reference/) and [Pinata uploads](https://docs.pinata.cloud/files/uploading-files) before enabling adapters. No paid requests were made.
- Read-only Fuji probe near block 63464657 on chain 43113 found code at `0x75123e5fF2efB0ECa8b8DaBE532c0f4844BBa439` with keccak256 `0xecbbdafac2ab2e3ee62cded34abc10b7a4e86b18c3c42833e2f5d17837dd4bf9`. Reads returned Dream Mint Verse, DMV, mintPrice 10000000000000000 wei and totalSupply 2. `tokenByIndex(0)` reverted. This does not establish ABI parity with the checked-in source. No transactions were signed or sent.
- The unused optimized minting hook calls `/api/upload-metadata`, which has no handler in the repository. The active solo and story paths use `useNFTMinting`. Never expose deployment keys via Vite.
