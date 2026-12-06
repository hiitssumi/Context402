# 0011 — Capped Quote as per-request x402 `exact` requirements, kept in Gateway memory

Status: accepted (2026-12-06)

## Context

A paid request's price is known only after the Access Check and depends on the request (ADR-0002), but x402 middleware prices a route statically. Blocky402 (testnet: `https://api.testnet.blocky402.com`, no API key) supports `exact` on `hedera:testnet`; native HBAR is asset `0.0.0`, amounts in tinybars, and the facilitator's fee payer (from `GET /supported`) pays the network fee.

## Decision

- The Gateway builds the 402 itself with `@x402/core`'s resource server + facilitator client and `@x402/hedera`'s `ExactHederaScheme` (2.32.0): `price: { asset: "0.0.0", amount: <tinybars> }`, `payTo` = the Gateway account, `maxTimeoutSeconds: 120`, `extra.quoteId`.
- The Capped Quote lives in Gateway memory for 120s, bound to the signing account and the sha256 of the request body, and is taken at most once. The paid retry must repeat the signed request byte for byte and echo the quoted requirements exactly.
- Order: Access Check → (quote | verify) → payer must be the signing account → Chunk search → settle → HCS Receipt. Fetching before settling means a Chunk-service failure charges nothing.
- The replay guard (ADR-0010) keys on the signed request plus the `PAYMENT-SIGNATURE` header, so the paid retry of a 402 is not a replay; a replayed payment fails on the used quote.
- A Chunk query is exactly one Chunk fetch Step: 0.01 ℏ (1,000,000 tinybars). Its Capped Quote is that price, so charged = cap and the unused value (ADR-0002) is zero: no Refund. Orchestrated queries (#8) quote `maxSteps × 0.05 ℏ` and refund.
- A quote is taken before verify; any failure after that (invalid payment, Chunk service, settlement) needs a new quote, and nothing is charged unless settlement succeeded. A settlement call that errors (e.g. times out) may still have settled: it answers 502 and logs quote, account and amount for reconciliation.
- The Receipt (`type: receipt`, quoteId, owner, account, query, steps, price, charged, freshness "as asserted by Owner", settlementTx) goes to the same HCS topic as rejections. If HCS is down after settlement the caller still gets the Chunks, with `receipt: null`, and the failure is logged.

## Consequences

- A Gateway restart drops open quotes: callers re-quote. The Gateway must run as a single instance (#7) until quotes move to the database. At most 10,000 open quotes are kept (oldest dropped).
- Settlement waits for Hedera consensus (~3–5s) on each paid request.
- The `quotes`/`receipts` tables stay unused until the ledger (#11) needs them.
- `npm run smoke -- <owner ENS name>` in `gateway/` is the end-to-end testnet check (real HBAR).
