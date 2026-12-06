import { beforeEach, describe, expect, it } from "vitest";
import { BUILDER, callerWorld, employee, GATEWAY, OWNER, outsider, PAYOUT } from "./caller-world.js";

// Owner payout + Qualifying Revenue (#9): 50% of charged to the Owner's `context402-payout` when a paid
// query reads a Published Slice; payers controlled or funded by builder accounts are non-qualifying.
let w: Awaited<ReturnType<typeof callerWorld>>;
beforeEach(async () => {
  w = await callerWorld();
});

const chunks = (query: string) => ({ owner: OWNER, query, k: 3 });
const receipt = () => JSON.parse(w.deps.hedera.messages.at(-1)!);

describe("Owner payout", () => {
  it("pays the Owner 50% of charged when a paid query reads a Published Slice, and records it on the Receipt", async () => {
    const { accepted, res } = await w.quoteAndPay(outsider, "/v1/chunks", chunks("query costs"));
    expect(res.status).toBe(200);
    expect(w.deps.hedera.transfers).toEqual([{ to: PAYOUT, amount: 500_000n, memo: `Context402 payout ${accepted.extra.quoteId}`, txId: expect.any(String) }]);
    const txId = w.deps.hedera.transfers[0].txId;
    expect(res.body.payout).toEqual({ amount: "500000", to: PAYOUT, txId, hashscanUrl: `https://hashscan.io/testnet/transaction/${txId}` });
    expect(receipt().payout).toEqual({ amount: "500000", to: PAYOUT, txId });
  });

  it("pays nothing on a Private Slice query", async () => {
    const { res } = await w.quoteAndPay(employee, "/v1/chunks", chunks("paid leave"));
    expect(res.status).toBe(200);
    expect(res.body.payout).toBeNull();
    expect(receipt().payout).toBeNull();
    expect(w.deps.hedera.transfers).toHaveLength(0);
  });

  it("pays nothing when a Member's query reads a Published Slice (Members pay from the Owner's own Budget Wallets)", async () => {
    const { res } = await w.quoteAndPay(employee, "/v1/chunks", chunks("query costs"));
    expect(res.body.chunks.map((c: { sliceId: string }) => c.sliceId)).toEqual([w.pricing.id]);
    expect(res.body.payout).toBeNull();
    expect(w.deps.hedera.transfers).toHaveLength(0);
  });

  it("pays 50% of charged (after the Refund) on an orchestrated query", async () => {
    w.deps.inferenceService.script = [{ toolCall: { id: "c1", name: "fetch_chunks", arguments: { query: "query costs" } } }, { message: "A cent." }];
    const { res } = await w.quoteAndPay(outsider, "/v1/query", { owner: OWNER, question: "What does a query cost?" });
    expect(res.status).toBe(200);
    expect(res.body.charged).toBe("11000000");
    expect(res.body.refund.amount).toBe("39000000");
    expect(res.body.payout).toMatchObject({ amount: "5500000", to: PAYOUT });
    expect(w.deps.hedera.transfers.map((t) => [t.to, t.amount])).toEqual([[outsider.id, 39_000_000n], [PAYOUT, 5_500_000n]]);
  });

  it("skips the payout, and says so, when the Owner has no payout account", async () => {
    w.deps.ens.set(OWNER, "context402-payout", "0.0.0"); // placeholder
    const { res } = await w.quoteAndPay(outsider, "/v1/chunks", chunks("query costs"));
    expect(res.body.payout).toEqual({ amount: "500000", skipped: "Owner has no payout account" });
    expect(w.deps.hedera.transfers).toHaveLength(0);
  });

  it("still answers, and records the failure, when the payout transfer fails", async () => {
    w.deps.hedera.transfer = async () => {
      throw new Error("INVALID_ACCOUNT_ID");
    };
    const { res } = await w.quoteAndPay(outsider, "/v1/chunks", chunks("query costs"));
    expect(res.status).toBe(200);
    expect(res.body.payout).toEqual({ amount: "500000", to: PAYOUT, failed: true });
    expect(receipt().payout).toEqual({ amount: "500000", to: PAYOUT, failed: true });
  });
});

describe("Qualifying Revenue", () => {
  it("counts a payer never funded by a builder as qualifying", async () => {
    await w.quoteAndPay(outsider, "/v1/chunks", chunks("query costs"));
    expect(receipt().qualifying).toBe(true);
  });

  it("flags a payer that ever received HBAR from a builder account", async () => {
    w.deps.mirrorNode.fundedBy.set(outsider.id, [BUILDER]);
    await w.quoteAndPay(outsider, "/v1/chunks", chunks("query costs"));
    expect(receipt().qualifying).toBe(false);
  });

  it("doesn't count the Gateway's own Refunds and payouts as builder funding", async () => {
    w.deps.mirrorNode.fundedBy.set(outsider.id, [GATEWAY]);
    await w.quoteAndPay(outsider, "/v1/chunks", chunks("query costs"));
    expect(receipt().qualifying).toBe(true);
  });

  it("flags a builder account paying itself", async () => {
    const builder = { id: BUILDER, key: outsider.key };
    w.deps.mirrorNode.keys.set(BUILDER, w.deps.mirrorNode.keys.get(outsider.id)!);
    await w.quoteAndPay(builder, "/v1/chunks", chunks("query costs"));
    expect(receipt().qualifying).toBe(false);
  });
});
