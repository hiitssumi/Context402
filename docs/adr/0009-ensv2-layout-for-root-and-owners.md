# ENSv2 layout: one shared resolver, a subregistry per parent name

Partly superseded by ADR-0011: onboarded Owners get their own resolver and registry; the shared resolver keeps only the root and the demo Owner.

`context402.eth` lives on Sepolia ENSv2, where every name with children needs its own registry contract and records live in a `PermissionedResolver`. We deploy one `PermissionedResolver` proxy (via the ENS `VerifiableFactory`) and point the root, every Owner name and every Member name at it, and one `UserRegistry` proxy per name that has children (`context402.eth`, then each `<owner>.context402.eth`). Member names have no subregistry. The demo Owner `demo.context402.eth` and its Members are held by the builders' wallet, which also holds the root; a real Owner's name is created for the Owner's own wallet.

## Considered options

- One resolver per Owner: cleaner ownership but one more deploy (gas) per Owner for no gain in the hackathon; the PermissionedResolver can grant per-name roles later.
- ENSv1 (`NameWrapper` subnames): ensjs 5.4 targets v2 on Sepolia and the hackathon is about ENSv2.

## Consequences

- Registration costs ~8 USDC / year for `context402`, paid in ENS's Sepolia test USDC. That token has an open mint, so the publish script mints what it needs and the wallet only needs Sepolia ETH.
- Deployed proxy addresses are saved in `chain/deployments/sepolia.json` (public data) so the publish script can be re-run without redeploying.
- Moving the demo Owner to a separate Owner wallet later is a transfer of `demo.context402.eth` plus a resolver role grant; nothing else changes.
- Besides the plan's keys, a demo Owner and its Members carry a `description` text record ("Demo data: …"), so anyone resolving them sees the data is made up.
- The chain scripts read `ENS_ROOT` (the only name in config), `SEPOLIA_RPC_URL`, `SEPOLIA_PRIVATE_KEY` or `SEPOLIA_KEY_FILE`, `PUBLIC_BASE_URL` (same as the Gateway's) and `DEMO_*_ACCOUNT`; Hedera accounts default to the placeholder `0.0.0`, which read-back lists until replaced.
- A re-run of publish skips any Owner name another wallet now holds: once transferred, its records are the Owner's.
