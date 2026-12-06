# 0015 — Ledger: HCS Receipts joined to the mirror node, nothing taken on trust

Status: accepted (2026-12-06)

## Context

The plan asks for a public ledger of the Gateway's books (revenue qualifying vs not, Refunds, Owner payouts, network fees, each linked to HashScan), with "ledger rows from the mirror node joined to receipts". Receipts are already public on HCS; there is no receipts table yet.

## Decision

- `GET /v1/ledger` (JSON) and `GET /ledger` (plain HTML rendered on the server, no client script) read the latest 100 messages of the Gateway's HCS topic from the mirror node (chunked messages reassembled), keep the Receipts, and join them by transaction id to the Gateway account's transactions on the mirror node since 10 minutes before the oldest of them. Public and unsigned; cached 30s.
- A row's revenue (charged) counts only if its settlement is on the mirror node, SUCCESS, crediting the Gateway exactly the quoted price. Refunds and payouts count only when their transactions are SUCCESS. A Receipt claiming more than the chain shows adds nothing.
- Qualifying = the Receipt's flag AND a fresh qualifying check (ADR-0013), so a payer later found builder-funded, or a builder account, never shows as qualifying.
- Network fees = every SUCCESS transaction the Gateway account paid for in the window: Receipts, rejections, Refunds, payouts. Settlement fees are Blocky402's, not ours.
- Every amount links to its transaction on HashScan.

## Consequences

- The ledger covers the latest 100 topic messages (Receipts and rejections); older history needs paging or the receipts table (later).
- Anyone who can write to the topic is limited by its submit key (the Gateway's); the join with the Gateway's own transactions keeps forged Receipts out of the totals.
