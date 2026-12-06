# ENSv2 layout: one shared resolver, a subregistry per parent name

`context402.eth` lives on Sepolia ENSv2, where every name with children needs its own registry contract and records live in a `PermissionedResolver`. We deploy one `PermissionedResolver` proxy (via the ENS `VerifiableFactory`) and point the root, every Owner name and every Member name at it, and one `UserRegistry` proxy per name that has children (`context402.eth`, then each `<owner>.context402.eth`). Member names have no subregistry. The demo Owner `demo.context402.eth` and its Members are held by the builders' wallet, which also holds the root; a real Owner's name is created for the Owner's own wallet.

## Considered options

- One resolver per Owner: cleaner ownership but one more deploy (gas) per Owner for no gain in the hackathon; the PermissionedResolver can grant per-name roles later.
- ENSv1 (`NameWrapper` subnames): ensjs 5.4 targets v2 on Sepolia and the hackathon is about ENSv2.

## Consequences

- Registration is paid in USDC on Sepolia (~8 USDC / year for `context402`), paid in ENS's Sepolia test USDC, which has an open mint; the publish script mints what it needs, so the wallet only needs Sepolia ETH.
- Deployed proxy addresses are saved in `chain/deployments/sepolia.json` (public data) so the publish script can be re-run without redeploying.
- Moving the demo Owner to a separate Owner wallet later is a transfer of `demo.context402.eth` plus a resolver role grant; nothing else changes.
