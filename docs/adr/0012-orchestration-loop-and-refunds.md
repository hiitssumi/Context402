# 0012 — Orchestration loop, cap and Refunds

Status: accepted (2026-12-06)

## Context

`POST /v1/query` answers a question by letting the model fetch Chunks as tool calls (ADR-0002). The buyer pays a Capped Quote (`maxSteps × 0.05 ℏ`, default 10 Steps, at most 20) upfront over x402 (ADR-0011); the Gateway meters Steps and refunds the unused value on-chain.

## Decision

- Loop: inference Step (0.05 ℏ) → if the model calls `fetch_chunks(query, k ≤ 10)`, a Chunk fetch Step (0.01 ℏ) over only the Slices the caller may read → repeat until the model answers. Before each Step, if it would take the total past the cap, the loop stops: the result is `partial: true`, `answer: null`, with the Chunks fetched so far (`chunks`) as its content; the full cap is charged and there is no Refund. (Asking the model for a final answer would itself be a Step past the cap.) `maxSteps` above 20 is refused, so no quote is unbounded.
- The Query's quote id is the inference session id (ADR-0007).
- Order: verify payment → run the loop → settle → Refund → Receipt. If the loop fails (Inference or Chunk service down), nothing is settled.
- Refund = cap − charged, sent by the Gateway account with memo `Context402 Refund <quoteId>`. Under 0.001 ℏ it is skipped (`{amount, skipped: "below 0.001 ℏ"}`); a failed transfer is logged and stated (`{amount, to, failed: true}`), never retried silently. The Gateway pays the Refund's network fee (~0.002 ℏ on testnet).
- The Receipt lists every Step (type, cost; a Chunk fetch also the Slices its Chunks came from), price (the cap), charged, the Refund (with its tx) and `partial`. Response field names follow the rest of the API (`txId`, not the plan's `tx`).
- `/v1/chunks` and `/v1/query` share one x402 helper (`payment.ts`); the Access Check (`check`) runs before any quote on both.
- `POST /v1/inference` (Direct Inference API, #11) runs the same loop, quote, Refund, payout, quota and Receipt rules over a conversation the caller brings: `messages` of 1–20 user/assistant turns (≤ 4,000 characters), ending with a user turn. No system turns: the Gateway's instructions stay in charge. The Receipt's `query` is the last user turn. A caller can write assistant turns the model never said; that only steers its own session, since what can be read is enforced in the Chunk search, not by the model (ADR-0001).

## Consequences

- A failed Refund needs a manual transfer; the Receipt and logs say how much and to whom. A transfer whose receipt timed out may still have gone through: check the mirror node for the `Context402 Refund <quoteId>` memo before resending.
- LLM and embedding costs are ours (off-chain); the per-Step prices are what the buyer pays.
