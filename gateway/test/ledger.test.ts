import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { FAKE_FEES } from "../src/adapters/fakes.js";
import { BUILDER, callerWorld, employee, OWNER, outsider, PAYOUT } from "./caller-world.js";

// Ledger (#12): Receipts from HCS joined to the Gateway's transactions on the mirror node.
let w: Awaited<ReturnType<typeof callerWorld>>;
beforeEach(async () => {
  w = await callerWorld();
  w.deps.mirrorNode.fundedBy.set(employee.id, [BUILDER]); // a builder-funded Member
});

const chunks = (query: string) => ({ owner: OWNER, query, k: 3 });
const ledger = async () => (await request(w.app).get("/v1/ledger")).body;

/** Three paid queries: employee Chunk query (non-qualifying), outsider Published query (qualifying, payout), employee orchestrated query (Refund). */
async function trade() {
  await w.quoteAndPay(employee, "/v1/chunks", chunks("paid leave"));
  w.clock += 1000;
  await w.quoteAndPay(outsider, "/v1/chunks", chunks("query costs"));
  w.clock += 1000;
  w.deps.inferenceService.script = [{ message: "Twenty days." }];
  await w.quoteAndPay(employee, "/v1/query", { owner: OWNER, question: "leave?", maxSteps: 2 });
  w.deps.hedera.messages.push(JSON.stringify({ type: "rejection", owner: OWNER })); // rejections are not revenue
}

describe("GET /v1/ledger", () => {
  it("splits verified revenue into qualifying and not, totals Refunds, payouts and fees, and links every amount", async () => {
    await trade();
    const l = await ledger();
    expect(l.gatewayAccount).toBe("0.0.5000");
    expect(l.rows).toHaveLength(3);
    expect(l.totals).toEqual({
      qualifyingRevenue: "1000000", // outsider's Chunk query
      nonQualifyingRevenue: String(1_000_000 + 5_000_000), // employee's Chunk query + query charged 1 Step
      refunds: "5000000", // query cap 0.1 ℏ − charged 0.05 ℏ
      payouts: "500000",
      networkFees: String(2n * FAKE_FEES.transfer + 4n * FAKE_FEES.message), // Refund + payout, 3 Receipts + 1 rejection
    });
    const outsiderRow = l.rows.find((r: { account: string }) => r.account === outsider.id);
    expect(outsiderRow).toMatchObject({ owner: OWNER, qualifying: true, verified: true, charged: "1000000", payout: { amount: "500000", to: PAYOUT } });
    for (const link of [outsiderRow.settlement, outsiderRow.payout, outsiderRow.receipt]) expect(link.hashscanUrl).toBe(`https://hashscan.io/testnet/transaction/${link.txId}`);
  });

  it("counts nothing for a Receipt whose settlement the mirror node doesn't have", async () => {
    await w.quoteAndPay(outsider, "/v1/chunks", chunks("query costs"));
    w.deps.mirrorNode.missing.add("0.0.7162784-1700000000-000000001");
    const l = await ledger();
    expect(l.rows[0].verified).toBe(false);
    expect(l.totals.qualifyingRevenue).toBe("0");
  });

  it("never shows a builder-funded payer as qualifying, even if its Receipt said so", async () => {
    await w.quoteAndPay(outsider, "/v1/chunks", chunks("query costs")); // qualifying when paid
    expect(JSON.parse(w.deps.hedera.messages[0]).qualifying).toBe(true);
    w.deps.mirrorNode.fundedBy.set(outsider.id, [BUILDER]); // later found builder-funded
    const l = await ledger();
    expect(l.rows[0].qualifying).toBe(false);
    expect(l.totals).toMatchObject({ qualifyingRevenue: "0", nonQualifyingRevenue: "1000000" });
  });
});

describe("GET /ledger", () => {
  it("renders totals and per-row HashScan links, escaping what it shows", async () => {
    await trade();
    w.deps.hedera.messages.push(JSON.stringify({ type: "receipt", quoteId: "q", owner: "<script>x</script>", account: "0.0.1", price: "1", charged: "1", settlementTx: "0.0.1-1-1", at: "now" }));
    const res = await request(w.app).get("/ledger");
    expect(res.status).toBe(200);
    expect(res.type).toBe("text/html");
    expect(res.text).toContain("Qualifying revenue");
    expect(res.text).toContain("0.01 ℏ"); // qualifying revenue
    expect(res.text).toContain('href="https://hashscan.io/testnet/transaction/');
    expect(res.text).not.toContain("<script>x");
    expect(res.text).toContain("&#60;script&#62;");
  });
});
