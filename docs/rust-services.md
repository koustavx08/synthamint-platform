# Rust service configuration

## Generation · #20

Leave flags unset for the legacy client. Start with the PostgreSQL setup in [collaboration.md](collaboration.md), including the explicit migration command after every update. Set these **server** variables in addition to the dedicated database URL and audience.

- `SYNTHA_OPENAI_KEY` enables the [story model](https://developers.openai.com/api/docs/models/gpt-5.4-mini) through Chat Completions and [image model](https://developers.openai.com/api/docs/models/gpt-image-1.5) through [Image Generations](https://developers.openai.com/api/docs/guides/image-generation). The adapter requests 1024×1024 PNG. It pins model IDs in code. The legacy DALL-E, Stability, Hugging Face and Replicate paths remain outside Rust mode. Account entitlement must be tested separately.
- `SYNTHA_GATEWAY_TOKEN` is a random secret of at least 32 characters shared by the API and authenticated reverse proxy. Strip any incoming `X-Syntha-Gateway` header and inject the trusted value **after** authentication and per-user quotas. Never expose the Rust listener directly. In local development only, launch Vite with this variable in its process environment so its loopback proxy adds the header. Never put provider keys in Vite.
- Set `VITE_RUST_AI=true` on the frontend and remove all VITE provider credentials. Enable `VITE_RUST_COLLAB=true` separately for shared generation. Leave the server preview switch off. The same image is retrieved for both authenticated participants. A failed generation returns to prompting. A stale generation is recovered by the scheduled cleanup after two minutes plus up to five minutes of sweep delay.

POST `/api/v1/ai` with a fresh random UUID in `X-Result-Key`. Send `{"kind":"image","prompt":"night sky"}` or `{"kind":"story","prompts":["night","dawn"],"useComicStyle":true,"characterDialogue":false,"maxLength":800,"temperature":0.8}`. The response includes id and result. GET `/api/v1/ai/{id}` with the same key to retrieve a result for 24 hours. The browser retains keys per tab. Shared images have a separate access scope. Protect stored media and stories as user data. Do not log request bodies or credentials.

Six concurrent requests and 24 starts per minute are allowed per replica. There is one bounded retry for explicit 429 responses, no redirect following and a 95-second overall provider deadline. Give the reverse proxy at least 105 seconds. A failed request does not fall back to browser credentials. Test adapters locally with `cargo test -p ai`. No live provider calls run in CI.

## Composition and IPFS · #21

Set `SYNTHA_PINATA_JWT` only on the Rust server with the gateway above. Enable `VITE_RUST_STORAGE=true` alongside Rust AI. The client skips localStorage credentials and never sends a Pinata secret. Existing legacy browser keys are left untouched for rollback. Rotate previously exposed secrets. The [Pinata v3 upload endpoint](https://docs.pinata.cloud/api-reference/endpoint/upload-a-file) receives public files. Mint only content intended to be public.

- POST `/api/v1/media/compose` with images (one to six inline PNG/JPEG data URLs), layout, width and height. Maximum JSON body 52 MiB, panel size 1024², canvas edges 4096. Returns a PNG data URL as comicUrl.
- POST `/api/v1/storage/pin` with image and metadata. Maximum body 13 MiB. Image content is decoded and re-encoded, and the service supplies the image URI. Both responses must contain valid CIDs. If the second upload fails, the first file may remain pinned. Check the provider dashboard before retrying. No automatic unpin or paid retry is attempted.
- Allow two concurrent uploads or compositions per process. Enforce matching proxy limits and a per-user quota. Run `node scripts/test-media.mjs` after building. Storage tests use a local HTTP fixture. No live pins are required.
