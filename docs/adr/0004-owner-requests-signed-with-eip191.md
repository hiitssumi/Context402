# Owner requests are signed with EIP-191 over the canonical request

Owner routes (paste import, Slice edits, later Notion/Drive import) must prove the caller controls the Owner wallet that holds the Owner's ENS name. The client signs `METHOD|path|sha256hex(body)|ts` (path includes any query string) with `personal_sign` (EIP-191) and sends `x-c402-address` (the signer), `x-c402-ts` (unix seconds), and `x-c402-sig`. The Gateway rebuilds the string from the raw request, verifies the signature against `x-c402-address` (401 if invalid), rejects stale timestamps (±60s) with 401, and compares the signer to the ENS name's current owner (403 on mismatch). The same canonical string is used for Members' Hedera-key signatures, so there is one request format to implement in the web app and MCP.

## Consequences

- No sessions or API keys: every Owner request is signed. The web app signs with the connected wallet.
- The claimed address is explicit so a tampered request is a clear 401, not a recovered stranger. Only EOA Owner wallets are verified (no ERC-1271 smart-contract wallets).
- Replays inside the 60s window are possible; Owner writes are idempotent-ish edits, accepted for the MVP.
