import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { PrivateKey } from "@hashgraph/sdk";
import { canonicalRequest } from "../src/canonical.js";
import type { GatewayContext } from "../src/gateway.js";
import type { Payer, PaymentResponse } from "../src/payer.js";
import { hederaRequestSigner } from "../src/signer.js";

export interface RecordedRequest {
  method: string;
  path: string;
  body: string;
  headers: Record<string, string | string[] | undefined>;
}

export interface FakeGateway {
  url: string;
  requests: RecordedRequest[];
  close: () => Promise<void>;
}

/** A local Gateway we control: records every request and lets each test answer it. */
export async function startFakeGateway(handler: (req: RecordedRequest, res: ServerResponse) => void | Promise<void>): Promise<FakeGateway> {
  const requests: RecordedRequest[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const recorded = { method: req.method ?? "GET", path: req.url ?? "/", body: Buffer.concat(chunks).toString("utf8"), headers: req.headers };
    requests.push(recorded);
    await handler(recorded, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

export function json(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(body));
}

/** Asserts every recorded request carries a signature by `publicKey` over the ADR-0004 canonical string. */
export function signedRequests(requests: RecordedRequest[], publicKey: PrivateKey["publicKey"]): boolean {
  return requests.every((r) => {
    const ts = Number(r.headers["x-c402-ts"]);
    const sig = String(r.headers["x-c402-sig"] ?? "");
    if (!Number.isInteger(ts) || !sig) return false;
    return publicKey.verify(Buffer.from(canonicalRequest(r.method, r.path, r.body, ts)), Buffer.from(sig, "hex"));
  });
}

export interface TestContext {
  ctx: GatewayContext;
  publicKey: PrivateKey["publicKey"];
  account: string;
  payments: Record<string, string>[];
  quoted: PaymentResponse[];
  payer: Payer;
}

/** A Gateway context for a Budget Wallet we generate in the test (no key is ever stored in a file). */
export function testContext(
  baseUrl: string,
  opts: { maxQuoteTinybars?: bigint; mirrorUrl?: string; hashscanBaseUrl?: string; fetch?: typeof fetch; retryDelayMs?: number } = {},
): TestContext {
  const key = PrivateKey.generateED25519();
  const account = "0.0.5005";
  const payments: Record<string, string>[] = [];
  const quoted: PaymentResponse[] = [];
  const payer: Payer = {
    quote: (response) => {
      quoted.push(response);
      const accepts = (response.body as { accepts?: { amount: string; extra?: { quoteId?: string } }[] }).accepts ?? [];
      const accepted = accepts[0];
      if (!accepted) throw new Error("no quote");
      return { amountTinybars: BigInt(accepted.amount), quoteId: accepted.extra?.quoteId };
    },
    payment: async () => {
      const headers = { "payment-signature": "stub-paid" };
      payments.push(headers);
      return headers;
    },
  };
  return {
    account,
    publicKey: key.publicKey,
    payments,
    quoted,
    payer,
    ctx: {
      baseUrl,
      owner: "demo.context402.eth",
      signer: hederaRequestSigner(account, key.toStringDer(), () => 1_800_000_000_000),
      payer,
      fetch: opts.fetch ?? fetch,
      maxQuoteTinybars: opts.maxQuoteTinybars ?? 100_000_000n,
      mirrorUrl: opts.mirrorUrl ?? baseUrl,
      hashscanBaseUrl: opts.hashscanBaseUrl ?? "https://hashscan.io/testnet/transaction",
      retryDelayMs: opts.retryDelayMs ?? 150,
    },
  };
}
