import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HttpMirrorNode } from "../src/adapters/mirror-node.js";

// Contract test against a stand-in for the mirror node's GET /accounts/{id}.
let server: Server;
let base: string;
let hits: string[];
const accounts: Record<string, unknown> = {
  "0.0.1": { key: { _type: "ED25519", key: "aa" } },
  "0.0.2": { key: { _type: "ECDSA_SECP256K1", key: "02bb" } },
  "0.0.3": { key: { _type: "ProtobufEncoded", key: "cc" } },
};

beforeEach(async () => {
  hits = [];
  server = createServer((req, res) => {
    hits.push(req.url ?? "");
    const tx = (req.url ?? "").match(/^\/api\/v1\/transactions\?account\.id=([^&]+).*?(?:&page=(\d+))?$/);
    if (tx) {
      // Two pages of credits for 0.0.1: a refund from the Gateway, then the account's funding by 0.0.8.
      const page = Number(tx[2] ?? 0);
      const pages = tx[1] === "0.0.1" ? [[{ account: "0.0.5", amount: -10 }], [{ account: "0.0.8", amount: -100 }]] : tx[1] === "0.0.9" ? Array(20).fill([]) : [[]];
      const next = page + 1 < pages.length ? `/api/v1/transactions?account.id=${tx[1]}&type=credit&page=${page + 1}` : null;
      const body = { transactions: [{ transfers: [...pages[page], { account: tx[1], amount: 1 }] }], links: { next } };
      return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    }
    const id = decodeURIComponent((req.url ?? "").replace("/api/v1/accounts/", ""));
    if (id === "0.0.500") return void res.writeHead(500).end();
    const body = accounts[id];
    res.writeHead(body ? 200 : 404, { "content-type": "application/json" }).end(JSON.stringify(body ?? { _status: {} }));
  });
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});
afterEach(() => new Promise<void>((r) => server.close(() => r())));

describe("HttpMirrorNode", () => {
  it("returns ED25519 and ECDSA keys, null for unknown or key-list accounts", async () => {
    const m = new HttpMirrorNode(base);
    expect(await m.getAccountKey("0.0.1")).toEqual({ type: "ED25519", key: "aa" });
    expect(await m.getAccountKey("0.0.2")).toEqual({ type: "ECDSA_SECP256K1", key: "02bb" });
    expect(await m.getAccountKey("0.0.3")).toBeNull();
    expect(await m.getAccountKey("0.0.404")).toBeNull();
  });

  it("caches keys for 60s", async () => {
    let now = 0;
    const m = new HttpMirrorNode(base, () => now);
    await m.getAccountKey("0.0.1");
    now = 59_000;
    await m.getAccountKey("0.0.1");
    expect(hits).toHaveLength(1);
    now = 61_000;
    await m.getAccountKey("0.0.1");
    expect(hits).toHaveLength(2);
  });

  it("throws on a mirror node error (Gateway answers 502)", async () => {
    await expect(new HttpMirrorNode(base).getAccountKey("0.0.500")).rejects.toThrow();
  });

  it("finds HBAR an account received from given senders, following pages", async () => {
    const m = new HttpMirrorNode(base);
    expect(await m.receivedHbarFrom("0.0.1", new Set(["0.0.8"]))).toBe(true); // on page 2
    expect(await m.receivedHbarFrom("0.0.1", new Set(["0.0.7"]))).toBe(false);
    expect(await m.receivedHbarFrom("0.0.2", new Set(["0.0.8"]))).toBe(false);
  });

  it("answers true (unproven) past 10 pages of history", async () => {
    const m = new HttpMirrorNode(base);
    expect(await m.receivedHbarFrom("0.0.9", new Set(["0.0.8"]))).toBe(true);
    expect(hits.filter((h) => h.includes("account.id=0.0.9"))).toHaveLength(10);
  });
});
