# Rust service configuration

## Generation · #20

Leave flags unset for the legacy client. Start with the PostgreSQL setup in [collaboration.md](collaboration.md), including the explicit migration command after every update. Set these **server** variables in addition to the dedicated database URL and audience.

- `SYNTHA_OPENAI_KEY` enables the [story model](https://developers.openai.com/api/docs/models/gpt-5.4-mini) through Chat Completions and [image model](https://developers.openai.com/api/docs/models/gpt-image-1.5) through [Image Generations](https://developers.openai.com/api/docs/guides/image-generation). The adapter requests 1024×1024 PNG. It pins model IDs in code. The legacy DALL-E, Stability, Hugging Face and Replicate paths remain outside Rust mode. Account entitlement must be tested separately.
- `SYNTHA_GATEWAY_TOKEN` is a random secret of at least 32 characters shared by the API and authenticated reverse proxy. Strip any incoming `X-Syntha-Gateway` header and inject the trusted value **after** authentication and per-user quotas. Never expose the Rust listener directly. In local development only, launch Vite with this variable in its process environment so its loopback proxy adds the header. Never put provider keys in Vite.
- Set `VITE_RUST_AI=true` on the frontend and remove all VITE provider credentials. Enable `VITE_RUST_COLLAB=true` separately for shared generation. Leave the server preview switch off. The same image is retrieved for both authenticated participants. A failed generation returns to prompting. A stale generation is recovered by the scheduled cleanup after two minutes plus up to five minutes of sweep delay.

POST `/api/v1/ai` with a fresh random UUID in `X-Result-Key`. Send `{"kind":"image","prompt":"night sky"}` or `{"kind":"story","prompts":["night","dawn"],"useComicStyle":true,"characterDialogue":false,"maxLength":800,"temperature":0.8}`. The response includes id and result. GET `/api/v1/ai/{id}` with the same key to retrieve a result for 24 hours. The browser retains keys per tab. Shared images have a separate access scope. Protect stored media and stories as user data. Do not log request bodies or credentials.

Six concurrent requests and 24 starts per minute are allowed per replica. There is one bounded retry for explicit 429 responses, no redirect following and a 95-second overall provider deadline. Give the reverse proxy at least 105 seconds. A failed request does not fall back to browser credentials. Test adapters locally with `cargo test -p ai`. No live provider calls run in CI.
