# Access rules are enforced by the server, rejections recorded on HCS

Payments settle on Hedera, and the only guardrail protocol on the table (Bloxchain) has official deployments only on EVM networks, where it could not touch a Hedera payment and would only have decided who reads which Slice. We dropped it: the Access Check runs in the Desk's server from the Org's Roster and per-Role rules, before any price is quoted, so a rejected caller is never charged. Every rejection is written to HCS so it is publicly auditable on the same chain as the money. This gave up the $1,750 Bloxchain prize in exchange for one fewer chain, no unverified SDK on the critical path, and ~5 hours redirected to recruiting paying counterparties.

## Consequences

- The caller proves who they are by signing the request with their Budget Wallet key before quoting; the payment must come from that same account.
- The Owner's Role definitions and Roster live in ENS (a roles record on the Owner's name; one name per Member carrying its Hedera account and Role). The Owner controls them; the server only reads (short cache) and enforces.
- There is no spend cap: a Member's money limit is their Budget Wallet's balance. Query Quota is enforced by the server.
- Sepolia is used only for ENS.
