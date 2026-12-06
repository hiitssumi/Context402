# Lessons

- Issue refs in prompts/docs (#n) are GitHub issue numbers; ticket titles are numbered one lower ("01" = #2).
- Neon `-pooler` hosts are transaction-mode: never use session advisory locks / session state there; use `pg_advisory_xact_lock` in one tx.
- When "simplifying" concurrent code, keep output order deterministic (index results, don't push from async callbacks).
- EVM sig auth: take the claimed address in a header and `verifyMessage`; pure recovery turns tampering into a 403 "stranger" instead of 401.
- Gateway must map Go-service 400s to 400 (else validation drift = 500s).
- Read provider terms before wiring a subscription API into a product backend; when terms block it, ask the provider (user did: OpenCode approved Go for this backend, 2026-12-06). Go chat needs a real per-Query `x-opencode-session`.
- pdfjs (unpdf) detaches the ArrayBuffer it is given and rejects Buffer: pass `new Uint8Array(buf)` (a copy), never a view on a pooled Node Buffer.
- No Go or Postgres on this machine (and installs are limited to skills): push early and let CI's gofmt/vet/race tests check Go changes.
- ensjs v2 on Sepolia: the `ensRegistry` contract is the .eth registry (holds 2LDs like `context402`), not a root above `eth`; read a name's subregistry from its parent registry with `getNameRegistryAddress`.
- Before starting a ticket, `git fetch` and check the issue/PR state: teammates work in parallel (#3 was merged by hiitssumi while a duplicate was being built).
- No Sepolia key for the real root? Publish under a test root (`ENS_ROOT=<test>.eth`) from a scratch copy with an empty deployments file; never point another wallet at the shared `deployments/sepolia.json`.
- HashScan has no per-HCS-message page: link `/testnet/transaction/<account>-<sec>-<nanos9>` (mirror-format tx id).
- x402 2.x: `@x402/core/http` `encode*Header` return a string (set it under `PAYMENT-*` yourself); the client's `x402HTTPClient.encodePaymentSignatureHeader` returns a headers object. HBAR price must be `{asset:"0.0.0", amount:<tinybars>}` (money strings reject 0.0.0).
- A per-request replay guard must let the x402 paid retry through: it repeats the signed request, often in the same second.
- Hedera testnet mirror node can lag consensus by minutes: poll mirror-node checks for minutes, not seconds; `order=asc` listings without a timestamp may come back empty (use `order=desc`).
- Never send Refunds/payouts from the account that funds test/builder accounts: "received HBAR from a builder" would taint every refunded payer.
- TDD slipped on #12 (ledger code before tests): when tests come after, mutation-check them (break the key line, see a test fail) before trusting a green run.
- Edit forms send only changed fields; never round-trip a stored timestamp through a lossy input.
