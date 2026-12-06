import { afterEach, describe, expect, it } from "vitest";
import {
  GATEWAY_TIMEOUT_MS,
  getReceipt,
  listSlices,
  MIRROR_ATTEMPTS,
  MIRROR_TIMEOUT_MS,
  PAID_RETRY_TIMEOUT_MS,
  queryContext,
  ToolError,
} from "../src/gateway.js";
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

const settlement = { txId: "0.0.999-1800000000-000000001", hashscanUrl: "https://hashscan.io/testnet/transaction/0.0.999-1800000000-000000001" };

const paidResult = {
  answer: "20 days of annual leave.",
  partial: false,
  citations: [{ sliceId: "s1", title: "Handbook", sourceUpdatedAt: "2026-12-01T00:00:00.000Z" }],
  chunks: [],
  steps: [{ type: "inference", cost: "5000000" }],
  charged: "5000000",
  refund: { amount: "15000000", txId: "0.0.999-1800000000-000000000", hashscanUrl: "https://hashscan.io/testnet/transaction/0.0.999-1800000000-000000000" },
  settlement,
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

  it("passes a null sourceUpdatedAt through instead of coercing it to an empty string", async () => {
    const fake = await fakeGateway((_req, res) =>
      json(res, 200, {
        owner: "demo.context402.eth",
        account: "0.0.5005",
        role: "employee",
        slices: [{ id: "s1", title: "Handbook", tags: ["hr"], visibility: "private", sourceUpdatedAt: null }],
      }),
    );
    const { ctx } = testContext(fake.url);

    const catalog = await listSlices(ctx);

    expect(catalog.slices).toEqual([{ id: "s1", title: "Handbook", tags: ["hr"], visibility: "private", sourceUpdatedAt: null }]);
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
      settlement,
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

  it("says the payment may have settled, with its quote id, when the paid retry fails", async () => {
    const fake = await fakeGateway((req, res) => {
      if (!req.headers["payment-signature"]) return json(res, 402, quote("20000000"));
      return json(res, 502, { error: "settlement failed" });
    });
    const { ctx } = testContext(fake.url);

    const thrown = await queryContext(ctx, { question: "Hi" }).catch((err: unknown) => err);
    expect(thrown).toBeInstanceOf(ToolError);
    expect(String(thrown)).toMatch(/may have settled/);
    expect(String(thrown)).toMatch(/q1/);
    expect(String(thrown)).toMatch(/settlement failed/);
  });

  it("says the payment may have settled when the paid retry times out", async () => {
    const fake = await fakeGateway((req, res) => {
      if (!req.headers["payment-signature"]) return json(res, 402, quote("20000000"));
      return json(res, 200, paidResult);
    });
    const timeoutOnPaid: typeof fetch = async (input, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      if (headers["payment-signature"]) throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
      return fetch(input, init);
    };
    const { ctx } = testContext(fake.url, { fetch: timeoutOnPaid });

    const thrown = await queryContext(ctx, { question: "Hi" }).catch((err: unknown) => err);
    expect(thrown).toBeInstanceOf(ToolError);
    expect(String(thrown)).toMatch(/may have settled/);
    expect(String(thrown)).toMatch(/q1/);
    expect(String(thrown)).toMatch(/timed out|aborted/i);
  });

  it("gives every Gateway fetch an abort signal (60s on the paid retry)", async () => {
    const fake = await fakeGateway((req, res) => {
      if (!req.headers["payment-signature"]) return json(res, 402, quote("20000000"));
      return json(res, 200, paidResult);
    });
    const signals: AbortSignal[] = [];
    const spy: typeof fetch = async (input, init) => {
      signals.push(init?.signal as AbortSignal);
      return fetch(input, init);
    };
    const { ctx } = testContext(fake.url, { fetch: spy });

    await queryContext(ctx, { question: "Hi" });

    expect(GATEWAY_TIMEOUT_MS).toBe(15_000);
    expect(PAID_RETRY_TIMEOUT_MS).toBe(60_000);
    expect(signals).toHaveLength(2);
    expect(signals.every((signal) => signal instanceof AbortSignal)).toBe(true);
  });
});

describe("get_receipt", () => {
  const receipt = { type: "receipt", quoteId: "q1", query: "How much annual leave?", charged: "5000000" };
  const message = (part: Buffer, number: number, total: number) => ({
    message: part.toString("base64"),
    consensus_timestamp: "1800000000.000000003",
    chunk_info: {
      initial_transaction_id: { account_id: "0.0.999", nonce: 0, scheduled: false, transaction_valid_start: "1800000000.000000002" },
      number,
      total,
    },
  });

  it("decodes a mirror-node message and links its transaction on HashScan", async () => {
    const fake = await fakeGateway((_req, res) => json(res, 200, message(Buffer.from(JSON.stringify(receipt)), 1, 1)));
    const { ctx } = testContext(fake.url);

    const got = await getReceipt(ctx, { topicId: "0.0.123", sequence: 7 });

    expect(got.receipt).toEqual(receipt);
    expect(got.hashscanUrl).toBe("https://hashscan.io/testnet/transaction/0.0.999-1800000000-000000002");
    expect(fake.requests[0].path).toBe("/topics/0.0.123/messages/7");
  });

  it("reassembles a chunked Receipt when the requested message is the last chunk", async () => {
    const bytes = Buffer.from(JSON.stringify(receipt));
    const parts = [bytes.subarray(0, 20), bytes.subarray(20)];
    const fake = await fakeGateway((req, res) => {
      if (req.path.endsWith("/messages/8")) return json(res, 200, message(parts[1], 2, 2));
      if (req.path.startsWith("/topics/0.0.123/messages?")) {
        return json(res, 200, {
          messages: [
            { ...message(Buffer.from('{"type":"rejection"}'), 1, 1), consensus_timestamp: "1799999999.000000000", chunk_info: { initial_transaction_id: { account_id: "0.0.999", transaction_valid_start: "1799999999.000000000" }, number: 1, total: 1 } },
            message(parts[0], 1, 2),
            message(parts[1], 2, 2),
          ],
        });
      }
      return json(res, 500, { error: "unexpected" });
    });
    const { ctx } = testContext(fake.url, { retryDelayMs: 0 });

    const got = await getReceipt(ctx, { topicId: "0.0.123", sequence: 8 });

    expect(got.receipt).toEqual(receipt);
    expect(fake.requests[1].path).toBe("/topics/0.0.123/messages?sequencenumber=gte:7&limit=4&order=asc");
  });

  it("reassembles a chunked Receipt when the requested message is the first chunk", async () => {
    const bytes = Buffer.from(JSON.stringify(receipt));
    const parts = [bytes.subarray(0, 20), bytes.subarray(20)];
    const fake = await fakeGateway((req, res) => {
      if (req.path.endsWith("/messages/7")) return json(res, 200, message(parts[0], 1, 2));
      return json(res, 200, { messages: [message(parts[1], 2, 2), message(parts[0], 1, 2)] });
    });
    const { ctx } = testContext(fake.url, { retryDelayMs: 0 });

    const got = await getReceipt(ctx, { topicId: "0.0.123", sequence: 7 });

    expect(got.receipt).toEqual(receipt);
    expect(fake.requests[1].path).toBe("/topics/0.0.123/messages?sequencenumber=gte:6&limit=4&order=asc");
  });

  it("returns the Receipt without a link when the chunk has no transaction id", async () => {
    const fake = await fakeGateway((_req, res) =>
      json(res, 200, { message: Buffer.from(JSON.stringify({ type: "receipt" })).toString("base64"), consensus_timestamp: "1800000000.000000003" }),
    );
    const { ctx } = testContext(fake.url);

    expect(await getReceipt(ctx, { topicId: "0.0.123", sequence: 7 })).toEqual({ receipt: { type: "receipt" }, hashscanUrl: null });
  });

  it("retries a 404 a bounded number of times (mirror lag) and then succeeds", async () => {
    let attempts = 0;
    const fake = await fakeGateway((_req, res) => {
      attempts++;
      if (attempts < 3) return json(res, 404, { _status: { messages: ["Not found"] } });
      return json(res, 200, message(Buffer.from(JSON.stringify(receipt)), 1, 1));
    });
    const { ctx } = testContext(fake.url, { retryDelayMs: 0 });

    expect((await getReceipt(ctx, { topicId: "0.0.123", sequence: 7 })).receipt).toEqual(receipt);
    expect(attempts).toBe(3);
  });

  it("reports a mirror-node error clearly after the bounded retries", async () => {
    const fake = await fakeGateway((_req, res) => json(res, 404, { _status: { messages: ["Not found"] } }));
    const { ctx } = testContext(fake.url, { retryDelayMs: 0 });

    await expect(getReceipt(ctx, { topicId: "0.0.123", sequence: 99 })).rejects.toThrow(/404/);
    expect(fake.requests).toHaveLength(MIRROR_ATTEMPTS);
  });

  it("gives the mirror-node fetch an abort signal (15s)", async () => {
    const fake = await fakeGateway((_req, res) => json(res, 200, message(Buffer.from(JSON.stringify(receipt)), 1, 1)));
    const signals: AbortSignal[] = [];
    const spy: typeof fetch = async (input, init) => {
      signals.push(init?.signal as AbortSignal);
      return fetch(input, init);
    };
    const { ctx } = testContext(fake.url, { fetch: spy });

    await getReceipt(ctx, { topicId: "0.0.123", sequence: 7 });

    expect(MIRROR_TIMEOUT_MS).toBe(15_000);
    expect(signals).toHaveLength(1);
    expect(signals[0]).toBeInstanceOf(AbortSignal);
  });

  it("takes the HashScan network from the context", async () => {
    const fake = await fakeGateway((_req, res) => json(res, 200, message(Buffer.from(JSON.stringify(receipt)), 1, 1)));
    const { ctx } = testContext(fake.url, { hashscanBaseUrl: "https://hashscan.io/mainnet/transaction" });

    expect((await getReceipt(ctx, { topicId: "0.0.123", sequence: 7 })).hashscanUrl).toBe(
      "https://hashscan.io/mainnet/transaction/0.0.999-1800000000-000000002",
    );
  });
});
