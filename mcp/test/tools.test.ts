import { afterEach, describe, expect, it } from "vitest";
import { getReceipt, listSlices, queryContext, ToolError } from "../src/gateway.js";
import { json, signedRequests, startFakeGateway, testContext, type FakeGateway } from "./helpers.js";

const open: FakeGateway[] = [];
async function fakeGateway(handler: Parameters<typeof startFakeGateway>[0]): Promise<FakeGateway> {
  const fake = await startFakeGateway(handler);
  open.push(fake);
  return fake;
}
afterEach(async () => {
  await Promise.all(open.splice(0).map((fake) => fake.close()));
});

const quote = (amount: string) => ({
  x402Version: 2,
  error: "payment required",
  resource: { url: "/v1/query", description: "Context402 query, up to 2 Steps" },
  accepts: [
    {
      scheme: "exact",
      network: "hedera:testnet",
      asset: "0.0.0",
      amount,
      payTo: "0.0.999",
      maxTimeoutSeconds: 120,
      extra: { quoteId: "q1" },
    },
  ],
});

const paidResult = {
  answer: "20 days of annual leave.",
  partial: false,
  citations: [{ sliceId: "s1", title: "Handbook", sourceUpdatedAt: "2026-12-01T00:00:00.000Z" }],
  chunks: [],
  steps: [{ type: "inference", cost: "5000000" }],
  charged: "5000000",
  refund: { amount: "15000000", txId: "0.0.999-1800000000-000000000", hashscanUrl: "https://hashscan.io/testnet/transaction/0.0.999-1800000000-000000000" },
  settlement: { txId: "0.0.999-1800000000-000000001", hashscanUrl: "https://hashscan.io/testnet/transaction/0.0.999-1800000000-000000001" },
  payout: null,
  receipt: { topicId: "0.0.123", sequence: 7, txId: "0.0.999-1800000000-000000002", hashscanUrl: "https://hashscan.io/testnet/transaction/0.0.999-1800000000-000000002" },
};

describe("list_slices", () => {
  it("maps the signed catalog to the Role and readable Slices", async () => {
    const fake = await fakeGateway((_req, res) =>
      json(res, 200, {
        owner: "demo.context402.eth",
        account: "0.0.5005",
        role: "employee",
        slices: [
          { id: "s1", title: "Handbook", tags: ["hr"], visibility: "private", sourceUpdatedAt: "2026-12-01T00:00:00.000Z" },
          { id: "s2", title: "Pricing", tags: [], visibility: "published", sourceUpdatedAt: "2026-11-30T00:00:00.000Z" },
        ],
      }),
    );
    const { ctx, publicKey, account } = testContext(fake.url);

    const catalog = await listSlices(ctx);

    expect(catalog).toEqual({
      role: "employee",
      slices: [
        { id: "s1", title: "Handbook", tags: ["hr"], visibility: "private", sourceUpdatedAt: "2026-12-01T00:00:00.000Z" },
        { id: "s2", title: "Pricing", tags: [], visibility: "published", sourceUpdatedAt: "2026-11-30T00:00:00.000Z" },
      ],
    });
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0].method).toBe("GET");
    expect(fake.requests[0].path).toBe("/v1/owners/demo.context402.eth/catalog");
    expect(fake.requests[0].headers["x-c402-account"]).toBe(account);
    expect(signedRequests(fake.requests, publicKey)).toBe(true);
  });
});

describe("query_context", () => {
  it("pays the 402 Capped Quote from the Budget Wallet and retries the identical body", async () => {
    const fake = await fakeGateway((req, res) => {
      if (!req.headers["payment-signature"]) return json(res, 402, quote("20000000"));
      return json(res, 200, paidResult);
    });
    const { ctx, publicKey, payments, quoted } = testContext(fake.url);

    const result = await queryContext(ctx, { question: "How much annual leave?", maxSteps: 2 });

    expect(result).toEqual({
      answer: paidResult.answer,
      partial: false,
      citations: paidResult.citations,
      steps: paidResult.steps,
      charged: "5000000",
      refund: paidResult.refund,
      payout: null,
      receipt: paidResult.receipt,
    });
    expect(payments).toHaveLength(1);
    expect(quoted).toHaveLength(1);
    expect(fake.requests).toHaveLength(2);
    expect(fake.requests[0].body).toBe(JSON.stringify({ owner: "demo.context402.eth", question: "How much annual leave?", maxSteps: 2 }));
    expect(fake.requests[1].body).toBe(fake.requests[0].body);
    expect(fake.requests[1].headers["payment-signature"]).toBe("stub-paid");
    expect(fake.requests[1].path).toBe("/v1/query");
    expect(signedRequests(fake.requests, publicKey)).toBe(true);
  });

  it("refuses to pay a quote above MAX_QUOTE_HBAR", async () => {
    const fake = await fakeGateway((_req, res) => json(res, 402, quote("200000000")));
    const { ctx, payments } = testContext(fake.url, { maxQuoteTinybars: 100_000_000n });

    const thrown = await queryContext(ctx, { question: "Anything" }).catch((err: unknown) => err);
    expect(thrown).toBeInstanceOf(ToolError);
    expect(String(thrown)).toMatch(/MAX_QUOTE_HBAR/);
    expect(payments).toHaveLength(0); // never a paid retry
    expect(fake.requests).toHaveLength(1);
  });

  it("surfaces a 403 rejection with its HashScan link and never pays", async () => {
    const fake = await fakeGateway((_req, res) =>
      json(res, 403, {
        error: "role intern may not read requested Slices",
        rejection: { topicId: "0.0.123", sequence: 9, txId: "0.0.999-1800000000-000000009", hashscanUrl: "https://hashscan.io/testnet/transaction/0.0.999-1800000000-000000009" },
      }),
    );
    const { ctx, payments } = testContext(fake.url);

    const thrown = await queryContext(ctx, { question: "Secret?" }).catch((err: unknown) => err);
    expect(thrown).toBeInstanceOf(ToolError);
    expect(String(thrown)).toMatch(/role intern may not read requested Slices/);
    expect(String(thrown)).toMatch(/https:\/\/hashscan\.io\/testnet\/transaction\/0\.0\.999-1800000000-000000009/);
    expect(payments).toHaveLength(0);
    expect(fake.requests).toHaveLength(1);
  });

  it("reports a paid query that the Gateway still refuses", async () => {
    const fake = await fakeGateway((req, res) => {
      if (!req.headers["payment-signature"]) return json(res, 402, quote("20000000"));
      return json(res, 502, { error: "settlement failed" });
    });
    const { ctx } = testContext(fake.url);

    await expect(queryContext(ctx, { question: "Hi" })).rejects.toThrow(/settlement failed/);
  });
});

describe("get_receipt", () => {
  it("decodes a mirror-node message and links its transaction on HashScan", async () => {
    const receipt = { type: "receipt", quoteId: "q1", query: "How much annual leave?", charged: "5000000" };
    const fake = await fakeGateway((_req, res) =>
      json(res, 200, {
        message: Buffer.from(JSON.stringify(receipt)).toString("base64"),
        consensus_timestamp: "1800000000.000000003",
        chunk_info: {
          initial_transaction_id: { account_id: "0.0.999", nonce: 0, scheduled: false, transaction_valid_start: "1800000000.000000002" },
          number: 1,
          total: 1,
        },
      }),
    );
    const { ctx } = testContext(fake.url);

    const got = await getReceipt(ctx, { topicId: "0.0.123", sequence: 7 });

    expect(got.receipt).toEqual(receipt);
    expect(got.hashscanUrl).toBe("https://hashscan.io/testnet/transaction/0.0.999-1800000000-000000002");
    expect(fake.requests[0].path).toBe("/topics/0.0.123/messages/7");
  });

  it("returns the Receipt without a link when the chunk has no transaction id", async () => {
    const fake = await fakeGateway((_req, res) =>
      json(res, 200, { message: Buffer.from(JSON.stringify({ type: "receipt" })).toString("base64"), consensus_timestamp: "1800000000.000000003" }),
    );
    const { ctx } = testContext(fake.url);

    expect(await getReceipt(ctx, { topicId: "0.0.123", sequence: 7 })).toEqual({ receipt: { type: "receipt" }, hashscanUrl: null });
  });

  it("reports a mirror-node error clearly", async () => {
    const fake = await fakeGateway((_req, res) => json(res, 404, { _status: { messages: ["Not found"] } }));
    const { ctx } = testContext(fake.url);

    await expect(getReceipt(ctx, { topicId: "0.0.123", sequence: 99 })).rejects.toThrow(/404/);
  });
});
