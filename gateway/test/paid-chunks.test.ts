import { decodePaymentResponseHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { canonicalRequest } from "../src/signing.js";
import { callerWorld, employee, intern, OWNER, pay, T0, type Account } from "./caller-world.js";

// Paid Chunk query (#6): Access Check → 402 Capped Quote → x402 payment → Chunks + HCS Receipt.
const PATH = "/v1/chunks";
const CHUNK_FETCH = "1000000"; // 0.01 ℏ in tinybars

let w: Awaited<ReturnType<typeof callerWorld>>;
beforeEach(async () => {
  w = await callerWorld();
});

const body = { owner: OWNER, query: "paid leave", k: 3 };
const call = (who: Account, b: unknown = body, payment?: Parameters<typeof w.call>[3]) => w.call(who, PATH, b, payment);
const quote = (who: Account, b: unknown = body) => w.quote(who, PATH, b);

describe("POST /v1/chunks: Capped Quote", () => {
  it("answers an allowed, unpaid request with 402 and a Capped Quote in tinybars, valid 120s, bound to the caller", async () => {
    const { res, required, accepted } = await quote(employee);
    expect(required.x402Version).toBe(2);
    expect(accepted).toMatchObject({ scheme: "exact", network: "hedera:testnet", asset: "0.0.0", amount: CHUNK_FETCH, payTo: "0.0.5000", maxTimeoutSeconds: 120 });
    expect(res.body.quote).toEqual({ id: accepted.extra.quoteId, account: employee.id, amount: CHUNK_FETCH, expiresAt: new Date((T0 + 120) * 1000).toISOString() });
    expect(w.deps.hedera.messages).toHaveLength(0);
    expect(w.deps.facilitator.settled).toHaveLength(0);
  });

  it("runs the Access Check before any price: a forbidden caller gets 403, even with a payment attached", async () => {
    const { accepted } = await quote(intern);
        const res = await call(intern, { ...body, sliceIds: [w.board.id] }, pay(accepted));
    expect(res.status).toBe(403);
    expect(w.deps.facilitator.verified).toHaveLength(0);
    expect(w.deps.facilitator.settled).toHaveLength(0);
  });
});

describe("POST /v1/chunks: paid", () => {
  it("returns Chunks with citations, settles once, and writes the Receipt to HCS with HashScan links", async () => {
    const { accepted } = await quote(employee);
    w.deps.facilitator.payer = employee.id;
    const res = await call(employee, body, pay(accepted));

    expect(res.status).toBe(200);
    expect(res.body.chunks).toEqual([
      expect.objectContaining({ sliceId: w.handbook.id, text: expect.stringContaining("Twenty days"), citation: { sliceId: w.handbook.id, title: "Handbook", sourceUrl: null, sourceUpdatedAt: "2026-11-01T00:00:00Z" } }),
    ]);
    expect(res.body.charged).toBe(CHUNK_FETCH);
    expect(res.body.settlement).toEqual({ txId: "0.0.7162784-1700000000-000000001", hashscanUrl: "https://hashscan.io/testnet/transaction/0.0.7162784-1700000000-000000001" });
    expect(res.body.receipt).toEqual({ topicId: "0.0.9000", sequence: 1, txId: expect.any(String), hashscanUrl: expect.stringMatching(/^https:\/\/hashscan\.io\/testnet\/transaction\//) });
    expect(decodePaymentResponseHeader(res.headers["payment-response"])).toMatchObject({ success: true, transaction: "0.0.7162784-1700000000-000000001" });
    expect(w.deps.facilitator.settled).toHaveLength(1);

    expect(JSON.parse(w.deps.hedera.messages[0])).toEqual({
      type: "receipt",
      quoteId: accepted.extra.quoteId,
      owner: OWNER,
      account: employee.id,
      query: "paid leave",
      steps: [{ type: "chunk_fetch", cost: CHUNK_FETCH, sliceIds: [w.handbook.id] }],
      price: CHUNK_FETCH,
      charged: CHUNK_FETCH,
      freshness: { note: "as asserted by Owner", slices: [{ sliceId: w.handbook.id, sourceUpdatedAt: "2026-11-01T00:00:00Z" }] },
      settlementTx: "0.0.7162784-1700000000-000000001",
      at: new Date(T0 * 1000).toISOString(),
    });
  });

  it("re-quotes (402) once the quote is past 120s, without settling", async () => {
    const { accepted } = await quote(employee);
    w.clock += 121_000;
    w.deps.facilitator.payer = employee.id;
    const res = await call(employee, body, pay(accepted));
    expect(res.status).toBe(402);
    expect(res.body.error).toMatch(/expired/);
    expect(res.body.quote.id).not.toBe(accepted.extra.quoteId);
    expect(w.deps.facilitator.settled).toHaveLength(0);
  });

  it("won't take another account's quote", async () => {
    const { accepted } = await quote(employee);
    w.deps.facilitator.payer = intern.id;
    const res = await call(intern, body, pay(accepted));
    expect(res.status).toBe(402);
    expect(res.body.error).toMatch(/another account/);
    expect(w.deps.facilitator.settled).toHaveLength(0);
  });

  it("rejects a payment from a different account than the signer", async () => {
    const { accepted } = await quote(employee);
    w.deps.facilitator.payer = "0.0.7777";
    const res = await call(employee, body, pay(accepted));
    expect(res.status).toBe(402);
    expect(res.body.error).toMatch(/signing account/);
    expect(w.deps.facilitator.settled).toHaveLength(0);
    expect(w.deps.hedera.messages).toHaveLength(0);
  });

  it("uses a quote once", async () => {
    const { accepted } = await quote(employee);
    w.deps.facilitator.payer = employee.id;
    expect((await call(employee, body, pay(accepted))).status).toBe(200);
    w.clock += 1000;
    const again = await call(employee, body, pay(accepted));
    expect(again.status).toBe(402);
    expect(w.deps.facilitator.settled).toHaveLength(1);
  });

  it("binds the quote to the request it priced", async () => {
    const { accepted } = await quote(employee);
    w.deps.facilitator.payer = employee.id;
    const res = await call(employee, { ...body, query: "something else", k: 50 }, pay(accepted));
    expect(res.status).toBe(402);
    expect(res.body.error).toMatch(/different request/);
    expect(w.deps.facilitator.settled).toHaveLength(0);
  });

  it("rejects a tampered amount in the payment", async () => {
    const { accepted } = await quote(employee);
    w.deps.facilitator.payer = employee.id;
    const res = await call(employee, body, pay({ ...accepted, amount: "1" }));
    expect(res.status).toBe(402);
    expect(w.deps.facilitator.settled).toHaveLength(0);
  });

  it("answers a malformed payment header with 400", async () => {
    const raw = JSON.stringify(body);
    const ts = T0;
    const sig = Buffer.from(employee.key.sign(Buffer.from(canonicalRequest("POST", PATH, raw, ts)))).toString("hex");
    const res = await request(w.app).post(PATH).set({ "x-c402-account": employee.id, "x-c402-ts": String(ts), "x-c402-sig": sig, "payment-signature": "not base64 json", "content-type": "application/json" }).send(raw);
    expect(res.status).toBe(400);
  });

  it("returns 402 and no Chunks when settlement fails", async () => {
    const { accepted } = await quote(employee);
    w.deps.facilitator.payer = employee.id;
    w.deps.facilitator.settleFails = true;
    const res = await call(employee, body, pay(accepted));
    expect(res.status).toBe(402);
    expect(res.body.chunks).toBeUndefined();
    expect(w.deps.hedera.messages).toHaveLength(0);
  });

  it("answers 502 (no Chunks, no Receipt) when the facilitator can't be reached to settle", async () => {
    const { accepted } = await quote(employee);
    w.deps.facilitator.payer = employee.id;
    w.deps.facilitator.settle = async () => {
      throw new Error("timeout");
    };
    const res = await call(employee, body, pay(accepted));
    expect(res.status).toBe(502);
    expect(res.body.chunks).toBeUndefined();
    expect(w.deps.hedera.messages).toHaveLength(0);
  });

  it("still returns the paid Chunks (receipt null) when the HCS Receipt write fails", async () => {
    const { accepted } = await quote(employee);
    w.deps.facilitator.payer = employee.id;
    w.deps.hedera.failWith = new Error("HCS down");
    const res = await call(employee, body, pay(accepted));
    expect(res.status).toBe(200);
    expect(res.body.chunks).toHaveLength(1);
    expect(res.body.receipt).toBeNull();
  });
});
