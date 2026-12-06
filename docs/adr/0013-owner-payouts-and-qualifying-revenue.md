# 0013 — Owner payouts and Qualifying Revenue flags

Status: accepted (2026-12-06)

## Context

Owners earn from publishing: when an Outside Agent pays for a query over Published Slices, the Owner gets 50% (plan: "Money"). Members pay from Budget Wallets the Owner funds, so paying the Owner out of their queries would be circular. Revenue must also be split into qualifying and not (GLOSSARY: Qualifying Revenue), honestly and automatically.

## Decision

- Payout = 50% of charged (tinybars, rounded down; after any Refund on `/v1/query`), sent by the Gateway account to the Owner's `context402-payout` ENS record with memo `Context402 payout <quoteId>`, when the payer is an Outside Agent and the Chunks it got include a Published Slice. Member queries never pay out, even when they read a Published Slice: this follows the plan ("When an Outside Agent pays for a Published Slice query") over the issue's looser "a paid query reads a Published Slice".
- It is sent right after settlement and the Refund and before the Receipt, so the Receipt records its tx (`payout: {amount, to, txId}`); an unset or `0.0.0` payout record is `{amount, skipped}`; a failed transfer is `{amount, to, failed: true}` and logged.
- Builder accounts come from `BUILDER_ACCOUNTS`. A payer is non-qualifying if it is one, or if the mirror node shows it ever received HBAR from one (credit history, newest first, up to 1,000 transactions; beyond that it counts as non-qualifying, since it can't be shown clean). A mirror-node error also counts as non-qualifying. Every Receipt carries `qualifying: true|false`.
- The Gateway account is never treated as a funder, even if listed: its outgoing transfers are Refunds and payouts, which would otherwise taint every payer. So the Gateway account must not be the account that funds demo or builder Budget Wallets.
- "Funded" is remembered per payer (up to 10,000); "clean" is checked on every paid query. The mirror node lags consensus by seconds (on bad days minutes), so funding in that window is missed until the next query.

## Consequences

- On testnet the Gateway account is separate from the operator that created the demo accounts (the operator is a builder account); the demo payers are correctly non-qualifying.
- The ledger (#11) can split revenue by the Receipt's `qualifying` flag.
- A failed payout needs a manual transfer; check the mirror node for the `Context402 payout <quoteId>` memo first (the transfer may have gone through).
- A builder that only paid the network fee of someone else's transfer to the payer also flags it: conservative, and rare.
