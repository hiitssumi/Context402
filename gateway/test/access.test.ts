import { PrivateKey } from "@hashgraph/sdk";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { fakeDeps } from "../src/adapters/fakes.js";
import type { Slice } from "../src/adapters/types.js";
import { canonicalRequest } from "../src/signing.js";

const OWNER = "demo.context402.eth";
const T0 = 1_765_000_000; // unix seconds

let deps: ReturnType<typeof fakeDeps>;
let clock: number;
let app: ReturnType<typeof createApp>;

/** A Hedera account with a key the fake mirror node knows. */
interface Account {
  id: string;
  key: PrivateKey;
}
const employee: Account = { id: "0.0.2001", key: PrivateKey.generateED25519() };
const intern: Account = { id: "0.0.2002", key: PrivateKey.generateECDSA() };
const outsider: Account = { id: "0.0.3003", key: PrivateKey.generateED25519() };

let handbook: Slice, expenses: Slice, board: Slice, pricing: Slice;

beforeEach(async () => {
  deps = fakeDeps();
  clock = T0 * 1000;
  app = createApp(deps, { now: () => clock });

  for (const a of [employee, intern, outsider]) {
    deps.mirrorNode.keys.set(a.id, {
      type: a.key.type === "ED25519" ? "ED25519" : "ECDSA_SECP256K1",
      key: a.key.publicKey.toStringRaw(),
    });
  }
  deps.ens.set(OWNER, "context402-roles", JSON.stringify({ employee: { tags: ["ops", "finance"] }, intern: { tags: ["handbook"] } }));
  deps.ens.set(OWNER, "context402-members", "employee, intern");
  deps.ens.set(`employee.${OWNER}`, "hedera-account", employee.id);
  deps.ens.set(`employee.${OWNER}`, "context402-role", "employee");
  deps.ens.set(`intern.${OWNER}`, "hedera-account", intern.id);
  deps.ens.set(`intern.${OWNER}`, "context402-role", "intern");

  const add = async (title: string, tags: string[], visibility: Slice["visibility"], owner = OWNER) =>
    (await deps.chunkService.createSlice({ owner, title, tags, visibility, text: `# ${title}\nbody`, source: "paste", sourceUrl: null, sourceUpdatedAt: null, demo: true })).slice;
  handbook = await add("Handbook", ["handbook"], "private");
  expenses = await add("Expense policy", ["finance"], "private");
  board = await add("Board deck Q4", ["board"], "private");
  pricing = await add("Public pricing", ["pricing"], "published");
  await add("Other owner's notes", ["handbook"], "published", "other.context402.eth");
});

function signed(method: "GET" | "POST", path: string, who: Account, body?: unknown, ts = T0) {
  const raw = body === undefined ? "" : JSON.stringify(body);
  const sig = Buffer.from(who.key.sign(Buffer.from(canonicalRequest(method, path, raw, ts)))).toString("hex");
  const req = request(app)[method === "GET" ? "get" : "post"](path)
    .set("x-c402-account", who.id)
    .set("x-c402-ts", String(ts))
    .set("x-c402-sig", sig);
  return body === undefined ? req : req.set("content-type", "application/json").send(raw);
}

const catalogPath = `/v1/owners/${OWNER}/catalog`;
const titles = (res: request.Response) => res.body.slices.map((s: Slice) => s.title);

describe("GET /v1/owners/:ens/catalog", () => {
  it("drops a removed Member to Outside Agent once the 60s Roster cache expires", async () => {
    const at = async (seconds: number) => {
      clock = (T0 + seconds) * 1000;
      return (await signed("GET", catalogPath, employee, undefined, T0 + seconds)).body.role;
    };
    expect(await at(0)).toBe("employee");
    // The Owner removes the employee Member in ENS (dashboard: drop from the list, delete its name).
    deps.ens.set(OWNER, "context402-members", "intern");
    deps.ens.records.delete(`employee.${OWNER}|hedera-account`);
    expect(await at(30)).toBe("employee"); // still cached
    expect(await at(61)).toBeNull();
  });

  it("shows an unsigned caller (Outside Agent) only Published Slices and never Private titles", async () => {
    const res = await request(app).get(catalogPath);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ owner: OWNER, role: null });
    expect(titles(res)).toEqual(["Public pricing"]);
    for (const hidden of ["Handbook", "Expense policy", "Board deck"]) expect(res.text).not.toContain(hidden);
  });

  it("grants a Member the Slices whose tags its Role allows, plus Published ones (ED25519 key)", async () => {
    const res = await signed("GET", catalogPath, employee);
    expect(res.status).toBe(200);
    expect(res.body.role).toBe("employee");
    expect(titles(res)).toEqual(["Expense policy", "Public pricing"]);
  });

  it("lists Slices by title, tags and visibility only, never where their source lives", async () => {
    const res = await signed("GET", catalogPath, employee);
    expect(Object.keys(res.body.slices[0]).sort()).toEqual(["demo", "id", "sourceUpdatedAt", "tags", "title", "visibility"]);
  });

  it("works for an ECDSA-keyed Member too", async () => {
    const res = await signed("GET", catalogPath, intern);
    expect(res.body.role).toBe("intern");
    expect(titles(res)).toEqual(["Handbook", "Public pricing"]);
  });

  it("treats a validly signed account not on the Roster as an Outside Agent", async () => {
    const res = await signed("GET", catalogPath, outsider);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ account: outsider.id, role: null });
    expect(titles(res)).toEqual(["Public pricing"]);
  });

  it("lists only the requested Owner's Slices", async () => {
    const res = await request(app).get("/v1/owners/other.context402.eth/catalog");
    expect(titles(res)).toEqual(["Other owner's notes"]);
  });

  it("normalizes the Owner's ENS name", async () => {
    const res = await request(app).get("/v1/owners/Demo.Context402.eth/catalog");
    expect(res.body.owner).toBe(OWNER);
  });

  it("rejects an invalid ENS name with 400", async () => {
    expect((await request(app).get("/v1/owners/bad..name/catalog")).status).toBe(400);
  });
});

describe("signed requests (Hedera key, ±60s)", () => {
  it.each([
    ["61s old", T0 - 61],
    ["61s in the future", T0 + 61],
  ])("rejects a timestamp %s with 401", async (_l, ts) => {
    expect((await signed("GET", catalogPath, employee, undefined, ts)).status).toBe(401);
  });

  it("accepts a timestamp within 60s", async () => {
    expect((await signed("GET", catalogPath, employee, undefined, T0 + 60)).status).toBe(200);
  });

  it("rejects a signature by a different key than the account's with 401", async () => {
    const sig = Buffer.from(outsider.key.sign(Buffer.from(canonicalRequest("GET", catalogPath, "", T0)))).toString("hex");
    const res = await request(app).get(catalogPath).set("x-c402-account", employee.id).set("x-c402-ts", String(T0)).set("x-c402-sig", sig);
    expect(res.status).toBe(401);
  });

  it("rejects a signature over a different path with 401", async () => {
    const sig = Buffer.from(employee.key.sign(Buffer.from(canonicalRequest("GET", "/v1/owners/x.eth/catalog", "", T0)))).toString("hex");
    const res = await request(app).get(catalogPath).set("x-c402-account", employee.id).set("x-c402-ts", String(T0)).set("x-c402-sig", sig);
    expect(res.status).toBe(401);
  });

  it("rejects an account the mirror node doesn't know with 401", async () => {
    const ghost = { id: "0.0.9999", key: PrivateKey.generateED25519() };
    expect((await signed("GET", catalogPath, ghost)).status).toBe(401);
  });

  it("rejects partial or malformed signature headers with 401", async () => {
    expect((await request(app).get(catalogPath).set("x-c402-account", employee.id)).status).toBe(401);
    expect((await request(app).get(catalogPath).set("x-c402-account", "alice").set("x-c402-ts", String(T0)).set("x-c402-sig", "00")).status).toBe(401);
  });
});

describe("Roster from ENS", () => {
  it("caches the Roster for 60s, then picks up the Owner's edit", async () => {
    await signed("GET", catalogPath, intern);
    deps.ens.set(`intern.${OWNER}`, "context402-role", "employee");

    clock = (T0 + 59) * 1000;
    expect((await signed("GET", catalogPath, intern, undefined, T0 + 59)).body.role).toBe("intern");
    clock = (T0 + 61) * 1000;
    expect((await signed("GET", catalogPath, intern, undefined, T0 + 61)).body.role).toBe("employee");
  });

  it("treats a Member whose Role isn't defined in context402-roles as an Outside Agent", async () => {
    deps.ens.set(`intern.${OWNER}`, "context402-role", "ceo");
    expect((await signed("GET", catalogPath, intern)).body.role).toBeNull();
  });

  it("treats everyone as an Outside Agent when context402-roles is malformed", async () => {
    deps.ens.set(OWNER, "context402-roles", "{not json");
    const res = await signed("GET", catalogPath, employee);
    expect(res.status).toBe(200);
    expect(res.body.role).toBeNull();
    expect(titles(res)).toEqual(["Public pricing"]);
  });

  it("returns 502 when ENS can't be read", async () => {
    deps.ens.failWith = new Error("rpc down");
    expect((await request(app).get(catalogPath)).status).toBe(502);
  });
});

describe("POST /v1/chunks Access Check", () => {
  const path = "/v1/chunks";

  it("rejects an intern asking for board material with 403, an HCS rejection link, and no payment", async () => {
    const res = await signed("POST", path, intern, { owner: OWNER, query: "Q4 board numbers", k: 5, sliceIds: [board.id] });

    expect(res.status).toBe(403);
    expect(res.headers["payment-required"]).toBeUndefined();
    expect(res.body.rejection).toEqual({
      topicId: "0.0.9000",
      sequence: 1,
      txId: "0.0.1001-1700000000-000000001",
      hashscanUrl: "https://hashscan.io/testnet/transaction/0.0.1001-1700000000-000000001",
    });
    expect(JSON.parse(deps.hedera.messages[0])).toMatchObject({
      type: "rejection",
      owner: OWNER,
      account: intern.id,
      role: "intern",
      sliceIds: [board.id],
    });
    expect(deps.facilitator.settled).toHaveLength(0);
  });

  it("takes the Role only from the Roster, ignoring a role in the request body", async () => {
    const res = await signed("POST", path, intern, { owner: OWNER, query: "board", k: 5, sliceIds: [board.id], role: "employee" });
    expect(res.status).toBe(403);
    expect(JSON.parse(deps.hedera.messages[0]).role).toBe("intern");
  });

  it("rejects a Slice id of another Owner the same way, without revealing it exists", async () => {
    const res = await signed("POST", path, employee, { owner: OWNER, query: "x", k: 5, sliceIds: ["00000000-0000-0000-0000-000000000000"] });
    expect(res.status).toBe(403);
  });

  it("rejects an Outside Agent when the Owner has no Published Slices", async () => {
    const res = await signed("POST", path, outsider, { owner: "empty.context402.eth", query: "x", k: 5 });
    expect(res.status).toBe(403);
    expect(JSON.parse(deps.hedera.messages[0])).toMatchObject({ account: outsider.id, role: null });
  });

  it("still returns 403 (with no link) when the HCS write fails", async () => {
    deps.hedera.failWith = new Error("hedera down");
    const res = await signed("POST", path, intern, { owner: OWNER, query: "board", k: 5, sliceIds: [board.id] });
    expect(res.status).toBe(403);
    expect(res.body.rejection).toBeNull();
  });

  it("lets an allowed caller past the Access Check without writing a rejection", async () => {
    const res = await signed("POST", path, employee, { owner: OWNER, query: "meals", k: 5, sliceIds: [expenses.id, pricing.id] });
    expect(res.status).not.toBe(403);
    expect(deps.hedera.messages).toHaveLength(0);
  });

  it("requires a signature (401) and valid input (400)", async () => {
    expect((await request(app).post(path).send({ owner: OWNER, query: "x" })).status).toBe(401);
    expect((await signed("POST", path, employee, { owner: OWNER, query: "" })).status).toBe(400);
    expect((await signed("POST", path, employee, { owner: OWNER, query: "x", k: 0 })).status).toBe(400);
    expect((await signed("POST", path, employee, { owner: OWNER, query: "x", sliceIds: [1] })).status).toBe(400);
    // Slice ids end up in the public HCS record: only UUIDs, at most 50.
    expect((await signed("POST", path, employee, { owner: OWNER, query: "x", sliceIds: ["spam on the public topic"] })).status).toBe(400);
    const many = Array.from({ length: 51 }, () => board.id);
    expect((await signed("POST", path, employee, { owner: OWNER, query: "x", sliceIds: many })).status).toBe(400);
    expect(deps.hedera.messages).toHaveLength(0);
  });

  it("rejects a replayed signed request with 401, so a captured request can't buy more HCS writes", async () => {
    const body = { owner: OWNER, query: "x", sliceIds: [board.id] };
    expect((await signed("POST", path, intern, body)).status).toBe(403);
    const replay = await signed("POST", path, intern, body);
    expect(replay.status).toBe(401);
    expect(deps.hedera.messages).toHaveLength(1);
    clock += 1000; // a fresh signature for the same request is fine
    expect((await signed("POST", path, intern, body, T0 + 1)).status).toBe(403);
  });

  it("doesn't let handbook access leak through for the employee (tags decide)", async () => {
    const res = await signed("POST", path, employee, { owner: OWNER, query: "x", k: 5, sliceIds: [handbook.id] });
    expect(res.status).toBe(403);
  });
});
