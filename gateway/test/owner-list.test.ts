import request from "supertest";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { fakeDeps } from "../src/adapters/fakes.js";
import { canonicalRequest } from "../src/signing.js";
import { signedRequest } from "./signed.js";

const OWNER_ENS = "demo.context402.eth";
const NOW = 1_765_000_000; // fixed clock, unix seconds

let deps: ReturnType<typeof fakeDeps>;
let owner: PrivateKeyAccount;
let stranger: PrivateKeyAccount;
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  deps = fakeDeps();
  owner = privateKeyToAccount(generatePrivateKey());
  stranger = privateKeyToAccount(generatePrivateKey());
  deps.ens.setOwner(OWNER_ENS, owner.address);
  app = createApp(deps, { now: () => NOW * 1000 });
});

function signed(method: "POST" | "PATCH" | "GET", path: string, body: unknown, signer = owner) {
  return signedRequest(app, method, path, body, signer, NOW);
}

describe("GET /v1/owners/:ens/slices (Owner dashboard listing)", () => {
  const path = `/v1/owners/${OWNER_ENS}/slices`;

  /** One Private paste Slice and one Published Slice with a source, plus a stranger's Slice. */
  async function seed() {
    await signed("POST", path, { title: "Private notes", text: "board only", tags: ["board"], visibility: "private" });
    await deps.chunkService.createSlice({
      owner: OWNER_ENS,
      title: "Handbook",
      text: "# Welcome",
      tags: ["ops", "public"],
      visibility: "published",
      source: "notion",
      sourceUrl: "https://www.notion.so/handbook",
      sourceUpdatedAt: "2026-11-30T09:00:00Z",
      demo: true,
    });
    await deps.chunkService.createSlice({
      owner: "other.context402.eth",
      title: "Other owner's slice",
      text: "not yours",
      tags: [],
      visibility: "published",
      source: "paste",
      sourceUrl: null,
      sourceUpdatedAt: null,
      demo: false,
    });
  }

  it("returns all of the Owner's Slices (private and published) with their listing fields", async () => {
    await seed();
    const res = await signed("GET", path, undefined);

    expect(res.status).toBe(200);
    expect(res.body.slices.map((s: { title: string }) => s.title)).toEqual(["Private notes", "Handbook"]);
    expect(res.body.slices[0]).toMatchObject({
      title: "Private notes",
      tags: ["board"],
      visibility: "private",
      source: "paste",
      sourceUrl: null,
      sourceUpdatedAt: null,
      demo: false,
    });
    expect(res.body.slices[1]).toMatchObject({
      title: "Handbook",
      tags: ["ops", "public"],
      visibility: "published",
      source: "notion",
      sourceUrl: "https://www.notion.so/handbook",
      sourceUpdatedAt: "2026-11-30T09:00:00Z",
      demo: true,
    });
    // Only listing fields: no Slice text or Chunks.
    expect(Object.keys(res.body.slices[0]).sort()).toEqual([
      "demo",
      "id",
      "source",
      "sourceUpdatedAt",
      "sourceUrl",
      "tags",
      "title",
      "visibility",
    ]);
  });

  it("lists nothing for an Owner with no Slices", async () => {
    const res = await signed("GET", path, undefined);
    expect(res.status).toBe(200);
    expect(res.body.slices).toEqual([]);
  });

  it("normalizes the ENS name", async () => {
    const res = await signed("GET", "/v1/owners/Demo.Context402.eth/slices", undefined);
    expect(res.status).toBe(200);
  });

  it("rejects a valid signature from another wallet with 403", async () => {
    await seed();
    const res = await signed("GET", path, undefined, stranger);
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/does not hold/);
  });

  it("rejects an unsigned request with 401", async () => {
    const res = await request(app).get(path);
    expect(res.status).toBe(401);
  });

  it("rejects an invalid ENS name with 400", async () => {
    const res = await signed("GET", "/v1/owners/bad..name/slices", undefined);
    expect(res.status).toBe(400);
  });
});

describe("browser access (CORS)", () => {
  const path = `/v1/owners/${OWNER_ENS}/slices`;

  it("answers the signed-request preflight without requiring a signature", async () => {
    const res = await request(app)
      .options(path)
      .set("Origin", "http://localhost:5173")
      .set("Access-Control-Request-Method", "GET")
      .set("Access-Control-Request-Headers", "content-type,x-c402-address,x-c402-ts,x-c402-sig");
    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe("*");
    expect(res.headers["access-control-allow-headers"]).toMatch(/x-c402-sig/i);
  });

  it("lets a browser read a signed response", async () => {
    const sig = await owner.signMessage({ message: canonicalRequest("GET", path, "", NOW) });
    const res = await request(app)
      .get(path)
      .set("Origin", "http://localhost:5173")
      .set("x-c402-address", owner.address)
      .set("x-c402-ts", String(NOW))
      .set("x-c402-sig", sig);
    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe("*");
  });
});
