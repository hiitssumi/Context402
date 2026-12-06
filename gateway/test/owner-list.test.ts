import request from "supertest";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { fakeDeps } from "../src/adapters/fakes.js";
import type { Slice } from "../src/adapters/types.js";
import { signedRequest } from "./signed.js";

const OWNER_ENS = "acme.context402.eth";
const NOW = 1_765_000_000;
const path = `/v1/owners/${OWNER_ENS}/slices`;

let deps: ReturnType<typeof fakeDeps>;
let owner: PrivateKeyAccount;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  deps = fakeDeps();
  owner = privateKeyToAccount(generatePrivateKey());
  deps.ens.setOwner(OWNER_ENS, owner.address);
  app = createApp(deps, { now: () => NOW * 1000 });
  const add = (title: string, visibility: Slice["visibility"], o = OWNER_ENS) =>
    deps.chunkService.createSlice({ owner: o, title, tags: ["ops"], visibility, text: `${title} body text`, source: "paste", sourceUrl: null, sourceUpdatedAt: "2026-12-01T10:00:00Z", demo: false });
  await add("Handbook", "private");
  await add("Pricing", "published");
  await add("Someone else's notes", "published", "other.context402.eth");
});

describe("GET /v1/owners/:ens/slices", () => {
  it("lists only the signing Owner's Slices, Private and Published, without their text", async () => {
    const res = await signedRequest(app, "GET", path, undefined, owner, NOW);
    expect(res.status).toBe(200);
    expect(res.body.slices.map((s: Slice) => s.title).sort()).toEqual(["Handbook", "Pricing"]);
    expect(res.body.slices[0]).toMatchObject({ owner: OWNER_ENS, tags: ["ops"], source: "paste", sourceUpdatedAt: "2026-12-01T10:00:00Z" });
    expect(res.body.slices[0]).toHaveProperty("id");
    expect(res.text).not.toContain("body text");
  });

  it("rejects unsigned requests with 401 and wallets that don't hold the name with 403", async () => {
    expect((await request(app).get(path)).status).toBe(401);
    const stranger = privateKeyToAccount(generatePrivateKey());
    const res = await signedRequest(app, "GET", path, undefined, stranger, NOW);
    expect(res.status).toBe(403);
    expect(res.text).not.toContain("Handbook");
  });
});
