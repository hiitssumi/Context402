# 0010 — Caller requests signed with the Budget Wallet's Hedera key

Status: accepted (2026-12-06)

## Context

The Access Check needs to know which Hedera account is calling before any price (ADR-0001), and the payment must later come from that same account. Owner routes already sign `METHOD|path|sha256hex(body)|ts` with an EVM key (ADR-0004).

## Decision

- Headers: `x-c402-account` (`0.0.x`), `x-c402-ts` (unix seconds, ±60s), `x-c402-sig` (hex).
- Signed bytes: the UTF-8 canonical string of ADR-0004, signed with the Hedera SDK `PrivateKey.sign` (ED25519 raw; ECDSA secp256k1 over keccak256, as the SDK does).
- The Gateway verifies with the account's key from the mirror node (`GET /accounts/{id}`, 60s cache). Key lists and threshold keys are not accepted (401).
- Role comes only from the Owner's ENS Roster (60s cache); unknown accounts are Outside Agents. Malformed `context402-roles` = no Roles.
- `GET /v1/owners/:ens/catalog` takes an optional signature (none = Outside Agent view). Any present-but-invalid signature is 401.
- A rejected Access Check is 403 with an HCS rejection message (`type: rejection`, owner, account, role, sliceIds, reason); if HCS is down the 403 stands without a link. Asking for a Slice id the caller can't read, including another Owner's, is the same rejection (no existence leak).

## Consequences

- Callers need the Hedera SDK (or equivalent) to sign; MCP wraps this for Members.
- Mirror-node lag: a brand-new account may 401 for a few seconds.
- Roster edits take up to 60s to apply.
