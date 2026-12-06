# 0013 — Owner payouts and Qualifying Revenue flags

Status: accepted (2026-12-06)

## Context

Owners earn from publishing: when an Outside Agent pays for a query over Published Slices, the Owner gets 50% (plan: "Money"). Members pay from Budget Wallets the Owner funds, so paying the Owner out of their queries would be circular. Revenue must also be split into qualifying and not (GLOSSARY: Qualifying Revenue), honestly and automatically.

## Decision

- Payout = 50% of charged (tinybars, rounded down; after any Refund on `/v1/query`), sent by the Gateway account to the Owner's `context402-payout` ENS record with memo `Context402 payout <quoteId>`, when the payer is an Outside Agent and the Chunks it got include a Published Slice. Member queries never pay out.
- It is sent right after settlement and the Refund and before the Receipt, so the Receipt records its tx (`payout: {amount, to, txId}`); an unset or `0.0.0` payout record is `{amount, skipped}`; a failed transfer is `{amount, to, failed: true}` and logged.
- Builder accounts come from `BUILDER_ACCOUNTS`. A payer is non-qualifying if it is one, or if the mirror node shows it ever received HBAR from one (credit history, newest first, up to 1,000 transactions; beyond that it counts as non-qualifying, since it can't be shown clean). A mirror-node error also counts as non-qualifying. Every Receipt carries `qualifying: true|false`.
- The Gateway account is never treated as a funder, even if listed: its outgoing transfers are Refunds and payouts, which would otherwise taint every payer. So the Gateway account must not be the account that funds demo or builder Budget Wallets.
- "Funded" is cached for good per payer; "clean" for 60s.

## Consequences

- On testnet the Gateway account is separate from the operator that created the demo accounts (the operator is a builder account); the demo payers are correctly non-qualifying.
- The ledger (#11) can split revenue by the Receipt's `qualifying` flag.
