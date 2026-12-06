import { beforeEach, describe, expect, it } from "vitest";
import { callerWorld, employee, intern, OWNER, T0 } from "./caller-world.js";

// Orchestrated query (#8): the model fetches Chunks as tool calls; the Gateway meters Steps
// (inference 0.05 ℏ, Chunk fetch 0.01 ℏ), stops at the cap and refunds the rest (ADR-0002).
const PATH = "/v1/query";
const INFERENCE = 5_000_000;
const FETCH = 1_000_000;

let w: Awaited<ReturnType<typeof callerWorld>>;
beforeEach(async () => {
  w = await callerWorld();
});

const fetchCall = (query: string, k = 3) => ({ toolCall: { id: `call-${query}`, name: "fetch_chunks", arguments: { query, k } } });
const ask = (maxSteps?: number) => ({ owner: OWNER, question: "How much paid leave do I get?", ...(maxSteps !== undefined ? { maxSteps } : {}) });

describe("POST /v1/query: Capped Quote", () => {
  it("quotes maxSteps × 0.05 ℏ (default 10 Steps)", async () => {
    expect((await w.quote(employee, PATH, ask())).accepted.amount).toBe(String(10 * INFERENCE));
    expect((await w.quote(employee, PATH, ask(3))).accepted.amount).toBe(String(3 * INFERENCE));
  });

  it("rejects bad input with 400 before quoting", async () => {
    expect((await w.call(employee, PATH, { owner: OWNER, question: "" })).status).toBe(400);
    expect((await w.call(employee, PATH, ask(0))).status).toBe(400);
    expect((await w.call(employee, PATH, { ...ask(), maxSteps: 21 })).status).toBe(400);
    expect(w.deps.facilitator.verified).toHaveLength(0);
  });
});

describe("POST /v1/query: paid", () => {
  it("meters each Step, answers with citations, refunds cap − charged on-chain, and lists it all on the Receipt", async () => {
    w.deps.inferenceService.script = [fetchCall("paid leave"), { message: "Twenty days a year." }];
    const { accepted, res } = await w.quoteAndPay(employee, PATH, ask());

    expect(res.status).toBe(200);
    const charged = 2 * INFERENCE + FETCH;
    const refund = 10 * INFERENCE - charged;
    expect(res.body).toMatchObject({
      answer: "Twenty days a year.",
      partial: false,
      citations: [{ sliceId: w.handbook.id, title: "Handbook", sourceUrl: null, sourceUpdatedAt: "2026-11-01T00:00:00Z" }],
      steps: [
        { type: "inference", cost: String(INFERENCE) },
        { type: "chunk_fetch", cost: String(FETCH), sliceIds: [w.handbook.id] },
        { type: "inference", cost: String(INFERENCE) },
      ],
      charged: String(charged),
      refund: { amount: String(refund), txId: expect.any(String), hashscanUrl: expect.stringContaining("hashscan.io/testnet/transaction/") },
      receipt: { topicId: "0.0.9000" },
    });
    expect(w.deps.hedera.transfers).toEqual([{ to: employee.id, amount: BigInt(refund), memo: `Context402 Refund ${accepted.extra.quoteId}`, txId: expect.any(String) }]);
    expect(w.deps.facilitator.settled).toHaveLength(1);

    const receipt = JSON.parse(w.deps.hedera.messages[0]);
    expect(receipt).toMatchObject({
      type: "receipt",
      quoteId: accepted.extra.quoteId,
      account: employee.id,
      query: "How much paid leave do I get?",
      steps: res.body.steps,
      price: String(10 * INFERENCE),
      charged: String(charged),
      refund: { amount: String(refund), txId: w.deps.hedera.transfers[0].txId },
      partial: false,
      freshness: { note: "as asserted by Owner", slices: [{ sliceId: w.handbook.id, sourceUpdatedAt: "2026-11-01T00:00:00Z" }] },
      at: new Date(T0 * 1000).toISOString(),
    });
    // The model was told what it fetched, under this Query's session.
    const calls = w.deps.inferenceService.calls;
    expect(calls.every((c) => c.sessionId === accepted.extra.quoteId)).toBe(true);
    expect(calls[1].messages.at(-1)).toMatchObject({ role: "tool", toolCallId: "call-paid leave", content: expect.stringContaining("Twenty days") });
  });

  it("fetches only Slices the caller may read", async () => {
    w.deps.inferenceService.script = [fetchCall("leave numbers"), { message: "ok" }];
    const { res } = await w.quoteAndPay(intern, PATH, ask());
    expect(res.status).toBe(200);
    expect(res.body.steps[1].sliceIds).toEqual([w.handbook.id]);
    expect(JSON.stringify(w.deps.inferenceService.calls)).not.toContain("Leave the numbers alone");
  });

  it("stops at the cap: partial, no answer, charges the full cap, no Refund", async () => {
    w.deps.inferenceService.script = [fetchCall("leave"), fetchCall("more leave"), { message: "too late" }];
    const { res } = await w.quoteAndPay(employee, PATH, ask(2)); // cap 0.1 ℏ: inference + fetch + inference would be 0.11 ℏ
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ answer: null, partial: true, charged: String(2 * INFERENCE), refund: null });
    expect(res.body.steps.map((s: { type: string }) => s.type)).toEqual(["inference", "chunk_fetch"]);
    expect(res.body.chunks).toEqual([expect.objectContaining({ sliceId: w.handbook.id, text: expect.stringContaining("Twenty days") })]);
    expect(w.deps.hedera.transfers).toHaveLength(0);
    expect(JSON.parse(w.deps.hedera.messages[0])).toMatchObject({ partial: true, charged: String(2 * INFERENCE), refund: null });
  });

  it("skips a Refund under 0.001 ℏ and says so on the Receipt", async () => {
    w.deps.inferenceService.script = [{ message: "Twenty days." }];
    const { res } = await w.quoteAndPay(employee, PATH, ask(1)); // one inference Step = the whole cap
    expect(res.body.refund).toEqual({ amount: "0", skipped: "below 0.001 ℏ" });
    expect(w.deps.hedera.transfers).toHaveLength(0);
    expect(JSON.parse(w.deps.hedera.messages[0]).refund).toEqual({ amount: "0", skipped: "below 0.001 ℏ" });
  });

  it("still answers, and records the failure, when the Refund transfer fails", async () => {
    w.deps.inferenceService.script = [{ message: "Twenty days." }];
    w.deps.hedera.transfer = async () => {
      throw new Error("INSUFFICIENT_PAYER_BALANCE");
    };
    const { res } = await w.quoteAndPay(employee, PATH, ask());
    expect(res.status).toBe(200);
    expect(res.body.refund).toEqual({ amount: String(9 * INFERENCE), to: employee.id, failed: true });
    expect(JSON.parse(w.deps.hedera.messages[0]).refund).toEqual({ amount: String(9 * INFERENCE), to: employee.id, failed: true });
  });

  it("settles nothing when the Inference service fails", async () => {
    w.deps.inferenceService.step = async () => {
      throw new Error("inference down");
    };
    const { res } = await w.quoteAndPay(employee, PATH, ask());
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(w.deps.facilitator.settled).toHaveLength(0);
    expect(w.deps.hedera.messages).toHaveLength(0);
  });

  it("runs the Access Check before quoting", async () => {
    w.deps.ens.set(OWNER, "context402-roles", "{}"); // nobody has a Role…
    w.deps.chunkService.slices.delete(w.pricing.id); // …and nothing is Published
    const res = await w.call(employee, PATH, ask());
    expect(res.status).toBe(403);
    expect(res.headers["payment-required"]).toBeUndefined();
  });
});
