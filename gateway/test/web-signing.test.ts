import request from "supertest";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { beforeEach, describe, expect, it } from "vitest";
import { canonicalRequest as webCanonicalRequest, signRequest } from "../../web/src/signing.js";
import { fakeDeps } from "../src/adapters/fakes.js";
import { createApp } from "../src/app.js";
import { canonicalRequest } from "../src/signing.js";

// Contract test for the Owner dashboard's signing module (web/src/signing.ts): it must produce
// the exact canonical string and headers the Gateway verifies (ADR-0004, ADR-0017).

const OWNER_ENS = "demo.context402.eth";
const NOW = 1_765_000_000; // fixed clock, unix seconds

let deps: ReturnType<typeof fakeDeps>;
let owner: ReturnType<typeof privateKeyToAccount>;
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  deps = fakeDeps();
  owner = privateKeyToAccount(generatePrivateKey());
  deps.ens.setOwner(OWNER_ENS, owner.address);
  app = createApp(deps, { now: () => NOW * 1000 });
});

describe("web signing module", () => {
  const path = `/v1/owners/${OWNER_ENS}/slices`;

  it.each([
    ["GET", path, ""],
    ["POST", path, JSON.stringify({ title: "Meals", text: "Up to 40 USD" })],
    ["PATCH", "/v1/slices/abc", JSON.stringify({ tags: ["ops"] })],
    ["POST", `${path}?x=1`, "héllo ✓ 世界"],
  ])("builds the same canonical string as the Gateway for %s %s", (method, httpPath, body) => {
    expect(webCanonicalRequest(method, httpPath, body, NOW)).toBe(canonicalRequest(method, httpPath, body, NOW));
  });

  it("creates a Slice with a request the Gateway's requireEvmSignature accepts", async () => {
    const body = {
      title: "Expense policy",
      text: "# Meals\nUp to 40 USD per day.",
      tags: ["ops", "finance"],
      visibility: "published",
      sourceUpdatedAt: "2026-12-01T10:00:00Z",
    };
    const signed = await signRequest("http://gateway.test", "POST", path, body, owner, NOW * 1000);

    const res = await request(app)
      .post(path)
      .set(signed.init.headers as Record<string, string>)
      .send(signed.init.body as string);

    expect(res.status).toBe(201);
    expect(res.body.slice).toMatchObject({ owner: OWNER_ENS, title: "Expense policy", visibility: "published" });
  });

  it("lists the Owner's Slices with a bodyless signed GET", async () => {
    await deps.chunkService.createSlice({
      owner: OWNER_ENS,
      title: "Handbook",
      text: "# Welcome",
      tags: ["ops"],
      visibility: "private",
      source: "paste",
      sourceUrl: null,
      sourceUpdatedAt: null,
      demo: false,
    });
    const signed = await signRequest("http://gateway.test", "GET", path, undefined, owner, NOW * 1000);

    const res = await request(app)
      .get(path)
      .set(signed.init.headers as Record<string, string>);

    expect(res.status).toBe(200);
    expect(res.body.slices.map((s: { title: string }) => s.title)).toEqual(["Handbook"]);
  });
});
