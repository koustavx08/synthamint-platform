# Rust service configuration

## Vercel generation service

The website rewrites POST /api/v1/ai to a separate Rust function. This lightweight deployment returns the generated result directly. It omits persistent IDs and retrieval, so the client only saves retrieval keys for the full API. Keep the full API below for authenticated sessions and durable storage.

Run `node scripts/stage-ai.mjs` to prepare a standalone directory in the OS temp directory. Link that directory to the dedicated synthamint-ai Vercel project. Add SYNTHA_CF_ACCOUNT_ID and SYNTHA_CF_AI_TOKEN as sensitive production settings there. Run `vercel deploy --prod` from the staged directory. The staged manifest targets Vercel's Rust 1.92 compiler independently of the workspace. Deploy again after changing the shared crates or rotating a token.

To run a live smoke test with server credentials in the process environment, use `cargo test -p ai --features live-smoke workers_ai_live -- --ignored`. This consumes quota for one image and one story.

The function accepts the production website origin only. This reduces unwanted browser traffic. Origin headers can be forged by non-browser callers. The 12 requests per client per minute and 24 per minute overall apply per warm function instance. Use Workers Free to prevent overage charges. A single comic can use seven requests. To roll back, promote the previous known-good deployment of the function, or disable generation by removing the frontend build flag and rewrite together. Never restore builds containing provider credentials.

## Generation · #20

Vite excludes provider keys from the client environment. Without Rust AI, solo generation is offline and the story demo uses templates. Start with the PostgreSQL setup in [collaboration.md](collaboration.md), including the explicit migration command after every update. Set these **server** variables in addition to the dedicated database URL and audience.

Choose exactly one provider. The API rejects incomplete or mixed credentials. It never switches to a paid provider when quota runs out.

- For [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/), use a Workers Free account to stop at the shared 10,000 Neurons/day allocation. Workers Paid can bill overages. Create a Workers AI token scoped to this account in the Cloudflare dashboard. Set `SYNTHA_CF_ACCOUNT_ID` (32 hex characters) and `SYNTHA_CF_AI_TOKEN` in the Rust service secret store. [FLUX.1 schnell](https://developers.cloudflare.com/workers-ai/models/flux-1-schnell/) accepts up to 2,048 characters per image, including blended prompts. The API converts JPEG to PNG. [Llama 3.3](https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/) writes the story. A three-panel comic requests three images and one story.
- `SYNTHA_OPENAI_KEY` enables the [story model](https://developers.openai.com/api/docs/models/gpt-5.4-mini) through Chat Completions and [image model](https://developers.openai.com/api/docs/models/gpt-image-1.5) through [Image Generations](https://developers.openai.com/api/docs/guides/image-generation). The adapter requests 1024×1024 PNG. It pins model IDs in code. Account entitlement must be tested separately.

For both providers

- `SYNTHA_GATEWAY_TOKEN` is a random secret of at least 32 characters shared by the API and authenticated reverse proxy. Strip any incoming `X-Syntha-Gateway` header and inject the trusted value **after** authentication and per-user quotas. Never expose the Rust listener directly. In local development only, launch Vite with this variable in its process environment so its loopback proxy adds the header. Never put provider keys in Vite.
- Set `VITE_RUST_AI=true` on the frontend and remove all VITE provider credentials. Enable `VITE_RUST_COLLAB=true` separately for shared generation. Leave the server preview switch off. The same image is retrieved for both authenticated participants. A failed generation returns to prompting. A stale generation is recovered by the scheduled cleanup after two minutes plus up to five minutes of sweep delay.

POST `/api/v1/ai` with a fresh random UUID in `X-Result-Key`. Send `{"kind":"image","prompt":"night sky"}` or `{"kind":"story","prompts":["night","dawn"],"useComicStyle":true,"characterDialogue":false,"maxLength":800,"temperature":0.8}`. The response includes id and result. GET `/api/v1/ai/{id}` with the same key to retrieve a result for 24 hours. The browser retains keys per tab. Shared images have a separate access scope. Protect stored media and stories as user data. Do not log request bodies or credentials.

Six concurrent requests and 24 starts per minute are allowed per replica. There is one bounded retry for explicit 429 responses, no redirect following and a 95-second overall provider deadline. Give the reverse proxy at least 105 seconds. A failed request does not fall back to browser credentials. Test adapters locally with `cargo test -p ai`. No live provider calls run in CI.

## Composition and IPFS · #21

Set `SYNTHA_PINATA_JWT` only on the Rust server with the gateway above. Enable `VITE_RUST_STORAGE=true` alongside Rust AI. The client skips localStorage credentials and never sends a Pinata secret. Existing legacy browser keys are left untouched for rollback. Rotate previously exposed secrets. The [Pinata v3 upload endpoint](https://docs.pinata.cloud/api-reference/endpoint/upload-a-file) receives public files. Mint only content intended to be public.

- POST `/api/v1/media/compose` with images (one to six inline PNG/JPEG data URLs), layout, width and height. Maximum JSON body 52 MiB, panel size 1024², canvas edges 4096. Returns a PNG data URL as comicUrl.
- POST `/api/v1/storage/pin` with image and metadata. Maximum body 13 MiB. Image content is decoded and re-encoded, and the service supplies the image URI. Both responses must contain valid CIDs. If the second upload fails, the first file may remain pinned. Check the provider dashboard before retrying. No automatic unpin or paid retry is attempted.
- Allow two concurrent uploads or compositions per process. Enforce matching proxy limits and a per-user quota. Run `node scripts/test-media.mjs` after building. Storage tests use a local HTTP fixture. No live pins are required.
