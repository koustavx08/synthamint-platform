# SynthaMint

SynthaMint is my personal project for turning text prompts into artwork and short comics. You can create on your own or blend prompts with another artist in a shared session, then mint the result as an ERC-721 NFT on the Avalanche Fuji testnet.

**[Koustav Singh](https://github.com/koustavx08)** · [Portfolio](https://koustavx08.vercel.app) · [MIT license](LICENSE)

## Rust backend

The [release guide](docs/release.md) covers the Axum API, PostgreSQL setup, Docker, feature flags, rollback and deployment checks. The [migration tracker](docs/rust-migration.md) links each change to the original audit. To run the stateless service locally with stable Rust, use `cargo run --locked -p synthamint-api` and check [health](http://127.0.0.1:3100/health). The browser still uses its existing paths until you enable the corresponding flags.

## Run locally

With Node.js and npm installed, run the following commands.

```sh
git clone https://github.com/koustavx08/synthamint-platform.git
cd synthamint-platform
npm install
npm run dev
```

Open [localhost:8080](http://localhost:8080). Start with **Solo Create** to try a prompt, or open **StoryMint** to build a comic panel by panel. The gallery is at [localhost:8080/gallery](http://localhost:8080/gallery).

## Configure features

Use [.env.example](.env.example) as a reference. Put the settings you need in `.env.local` and restart Vite after editing it. Values prefixed with `VITE_` are visible to anyone using the app. Keep private keys and service secrets out of the client.

| Feature | Setup |
| --- | --- |
| AI generation | Configure [server-side generation](docs/rust-services.md). Do not add provider keys to the frontend. |
| Shared sessions | See [Rust sessions](docs/collaboration.md). For legacy mode set `VITE_SOCKET_URL_DEVELOPMENT=http://localhost:3001`. Start the [Socket.IO server](collab-server/README.md) in a second terminal with `npm --prefix collab-server install` and `npm --prefix collab-server start`. |
| Minting | Connect a compatible wallet on Avalanche Fuji with test AVAX. See the [contract guide](contracts/README.md) to run your own deployment. |

## Development

The React and TypeScript app lives in [src](src). The optional collaboration server and Solidity contracts have separate dependencies so the frontend can run on its own.

| Command from the project root | Purpose |
| --- | --- |
| `npm run build` | Build the web app into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run lint` | Run ESLint |
| `npm run setup` | Install the Hardhat dependencies and compile the contracts |
| `npm run contracts:test` | Run the contract tests after setup |
