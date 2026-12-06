# 0017 — Owner dashboard is an SPA that calls the Gateway directly

Status: accepted (2026-12-06)

## Context

Owners need to see their Slices and edit tags, visibility, and source date without a CLI. Owner routes already prove control with an EIP-191 signature by the wallet that holds the Owner's ENS name (ADR-0004); there is no session, API key, or server-side Owner account to build.

## Decision

- `web/` is a Vite + React + TypeScript single-page app, configured with `VITE_GATEWAY_URL`. It talks to the Gateway's public HTTP API directly; there is no Context402 session, cookie, or backend-for-frontend.
- The SPA connects an injected EIP-1193 wallet (MetaMask on Sepolia) and signs every Owner request with `personal_sign` over the same canonical string as ADR-0004 (`METHOD|path|sha256hex(body)|ts`, headers `x-c402-address`, `x-c402-ts`, `x-c402-sig`), sending the exact bytes it signed. Signing and request building live in `web/src/signing.ts`; the Gateway's own `canonicalRequest` + `verifyMessage` verify it in a shared contract test.
- `GET /v1/owners/:ens/slices` (signed, ENS-holder checked) lists all of that Owner's Slices, Private and Published, for the dashboard. Paste upload reuses `POST /v1/owners/:ens/slices` and edits reuse `PATCH /v1/slices/:id`.
- Because the browser calls another origin, the Gateway sets CORS headers (`CORS_ORIGIN`, default `*`) and answers preflights. Signed requests carry no cookies, so any origin may call; the signature still gates every Owner route.

## Consequences

- No server session to revoke or protect; losing the wallet loses access, which is the Owner model.
- A wallet signature prompt appears per request (no session); acceptable for a small dashboard.
- The signing key never leaves the wallet, but the SPA's JS is the trust boundary for what is shown to the Owner.
- Roles/Roster editing, ENS writes, and onboarding are later parts; this app only lists Slices and edits their editable fields.
- Only EOA Owner wallets are supported (ADR-0004 has no ERC-1271).
