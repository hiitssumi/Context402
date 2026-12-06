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
    if ((req.url ?? "").startsWith("/api/v1/topics/0.0.77/messages")) {
      // Newest first: a 2-part message (seq 3–4), a plain one (seq 2), and the tail of a part-missing one (seq 1).
      const b64 = (s: string) => Buffer.from(s).toString("base64");
      const chunk = (seq: number, msg: string, start: string, n: number, total: number) => ({ sequence_number: seq, consensus_timestamp: `170000000${seq}.000000001`, message: b64(msg), chunk_info: { initial_transaction_id: { account_id: "0.0.5", transaction_valid_start: start }, number: n, total } });
      const messages = [chunk(4, "world", "1700000003.000000042", 2, 2), chunk(3, "hello ", "1700000003.000000042", 1, 2), { sequence_number: 2, consensus_timestamp: "1700000002.0", message: b64("plain"), chunk_info: { initial_transaction_id: { account_id: "0.0.5", transaction_valid_start: "1700000002.000000007" }, number: 1, total: 1 } }, chunk(1, "orphan", "1699999999.000000001", 2, 2)];
      return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ messages, links: { next: null } }));
    }
    if ((req.url ?? "").startsWith("/api/v1/transactions?account.id=0.0.5&timestamp")) {
      const transactions = [{ transaction_id: "0.0.5-1700000003-000000001", name: "CRYPTOTRANSFER", result: "SUCCESS", consensus_timestamp: "1700000003.1", charged_tx_fee: 200, transfers: [{ account: "0.0.5", amount: -1200 }, { account: "0.0.6", amount: 1000 }] }];
      return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ transactions, links: { next: null } }));
    }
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

  it("reads topic messages newest first, reassembling chunked ones and dropping incomplete ones", async () => {
    const m = new HttpMirrorNode(base);
    expect(await m.topicMessages("0.0.77", 10)).toEqual([
      { sequence: 4, consensusAt: "1700000004.000000001", txId: "0.0.5-1700000003-000000042", message: "hello world" },
      { sequence: 2, consensusAt: "1700000002.0", txId: "0.0.5-1700000002-000000007", message: "plain" },
    ]);
  });

  it("lists an account's transactions with fee payer, fee and net HBAR change", async () => {
    const m = new HttpMirrorNode(base);
    expect(await m.accountTransactions("0.0.5", "1700000000")).toEqual([
      { txId: "0.0.5-1700000003-000000001", name: "CRYPTOTRANSFER", result: "SUCCESS", consensusAt: "1700000003.1", payer: "0.0.5", fee: 200n, credit: -1200n, debited: ["0.0.5"] },
    ]);
  });
});
