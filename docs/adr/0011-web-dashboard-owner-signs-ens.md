# Web dashboard: Owner wallet signs ENS edits; each Owner holds its own resolver and registry

Partly supersedes ADR-0009: Owner names other than the demo Owner no longer use the shared resolver.

The Owner dashboard (`web/`) is a Vite + React single-page app with shadcn components that calls the Gateway's `/v1` API on the same origin (Vite's proxy in development; the deploy (#7) serves both under one host), so the Gateway needs no CORS. Gateway calls are signed with the connected wallet per ADR-0004 (EIP-191 over `METHOD|path|sha256(body)|ts`). Roles and Members are written straight to ENS by the Owner wallet: the Gateway never holds an Owner key and only reads the Roster (60s cache, ADR-0010).

Onboarding (`npm run onboard` in `chain/`) is run by the builders' wallet, which holds the root: it deploys a PermissionedResolver and a UserRegistry whose only role holder is the Owner wallet, then creates `<owner>.context402.eth` held by the Owner wallet and pointing at them. From then on the Owner signs every edit, and the builders' wallet can't write that Owner's records. It still administers the root's registry, so it could delete or replace the Owner name itself; that trust in the builders remains.

## Considered options

- Owner names on the shared resolver from ADR-0009 with per-name role grants: one fewer deploy, but the builders' wallet would keep resolver admin over every Owner's Roster.
- The Gateway writes ENS for the Owner: simpler UI, but the Gateway would hold a key that controls access rules, which ADR-0001 rules out.

## Consequences

- Onboarding costs the builders two proxy deploys plus a subname per Owner (and optionally some Sepolia ETH so the Owner can pay gas).
- Removing a Member deletes its name and drops it from `context402-members`; the Gateway stops honouring it once its Roster cache (≤60s) expires.
- The demo Owner stays on the shared resolver held by the builders' wallet (ADR-0009); the dashboard works for it when connected with that wallet.
