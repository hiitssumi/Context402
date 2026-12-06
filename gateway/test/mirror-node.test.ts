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
});
