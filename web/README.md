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

## What it does (part 2)

- Lists the Owner's Roles from `context402-roles` and Members from `context402-members` plus each Member name's `hedera-account` and `context402-role`.
- Edits Roles (add, rename, remove; tags; optional Query Quota as a whole number ≥ 0) and Members (add a label, Hedera account and Role; remove).
- Validates the same way the Gateway does: Member labels `^[a-z0-9-]+$`, accounts `^\d+\.\d+\.\d+$`, and every Member's Role must exist.
- Saves with the Owner wallet: only changed records are written, missing Member names are created under the Owner name, and each transaction is shown pending/confirmed with a Sepolia Etherscan link.
- Removing a Member only drops it from `context402-members`; its ENS name stays, and the Gateway's 60s Roster cache bounds when access ends.

The pure record parsing, validation and diffing live in `src/roster.ts` (`web/test/roster.test.ts`); ENS reads and Owner-signed writes live in `src/roster-chain.ts`. `VITE_ENS_ROOT` (default `context402.eth`) says which root the dashboard expects.

## Onboarding (ask the builders to onboard you)

The builders' wallet holds the root name, so a new Owner name is created and transferred by a script; after that the Owner wallet edits its own records:

```sh
cd chain
npm run onboard -- <label> <your Owner wallet address>
```

This creates `<label>.context402.eth` with its own UserRegistry, writes the default records (no demo `description`), grants your wallet `ROLE_SET_TEXT` on the shared resolver and `ROLE_REGISTRAR` on your name so you can create Member subnames, then transfers the name to you. It is idempotent and refuses a name held by another wallet. See ADR-0018.

If the connected wallet does not hold the name you entered, the dashboard shows this hint with your address filled in.

## Signing

`src/signing.ts` builds the canonical string `METHOD|path|sha256hex(body)|ts` and sends `x-c402-address`, `x-c402-ts`, `x-c402-sig` exactly as the Gateway verifies them. `web/test/gateway-contract.test.ts` imports the Gateway's own `canonicalRequest` and pins the same canonical vectors (the Gateway CI job does not install `web`).
