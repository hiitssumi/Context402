# Context402 Owner dashboard

A small SPA for an Owner: connect an injected wallet (MetaMask on Sepolia), enter the ENS name that wallet holds, and manage its Slices. Every request is signed with EIP-191 by the wallet; there is no account or session (ADR-0004, ADR-0017).

## Run

```sh
cp .env.example .env    # VITE_GATEWAY_URL, default http://localhost:8080
npm install
npm run dev
```

`npm run typecheck`, `npm test`, and `npm run build` cover CI.

## What it does (part 1)

- Lists all of the Owner's Slices, Private and Published (`GET /v1/owners/:ens/slices`).
- Paste upload: title, tags, visibility, optional source date, text (`POST /v1/owners/:ens/slices`).
- Inline edits: tags, visibility, source date (`PATCH /v1/slices/:id`).

Roles/Roster editing, ENS writes, and onboarding are later parts.

## Signing

`src/signing.ts` builds the canonical string `METHOD|path|sha256hex(body)|ts` and sends `x-c402-address`, `x-c402-ts`, `x-c402-sig` exactly as the Gateway verifies them. `web/test/gateway-contract.test.ts` imports the Gateway's own `canonicalRequest` and pins the same canonical vectors (the Gateway CI job does not install `web`).
