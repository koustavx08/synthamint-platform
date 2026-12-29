# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Creators making artwork or short comics, alone or with a second artist. Minting is optional.

## Product Purpose

SynthaMint turns written ideas into illustrations and illustrated stories. A creator should be able to start with a prompt, review the result and decide whether to mint.

## Operating Context

The React web app offers solo creation, two-person collaboration with approval, a panel-based story editor and a comic gallery. Wallets authenticate participants in Rust sessions and sign transactions on Avalanche Fuji. Availability depends on configured services.

## Capabilities and Constraints

Preserve the existing routes, role boundaries, service flags and wallet signing flow. Make preview, public IPFS upload and minting distinct decisions. Gallery entries come from chain data. Never present illustrative examples as real user mints or imply joint legal ownership.

## Product Principles

- Make creating a first image or story the primary task.
- Keep prompts and artwork available during review.
- Explain wallet requirements at the point of use.
- Distinguish demo artwork from a live result.
