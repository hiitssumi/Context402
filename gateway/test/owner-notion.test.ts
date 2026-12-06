import request from "supertest";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { fakeDeps } from "../src/adapters/fakes.js";
import { signedRequest } from "./signed.js";

const OWNER_ENS = "demo.context402.eth";
const NOW = 1_765_000_000;
const TOKEN = "ntn_secret_workspace_token";

const policyPage = {
  id: "11111111-1111-1111-1111-111111111111",
  title: "Travel policy",
  url: "https://www.notion.so/Travel-policy-11111111111111111111111111111111",
  lastEditedTime: "2026-12-02T08:30:00Z",
  markdown: "# Flights\nBook two weeks ahead.\n\n# Hotels\nUp to 150 USD per night.",
};
const notesPage = {
  id: "22222222-2222-2222-2222-222222222222",
  title: "Onboarding notes",
  url: "https://www.notion.so/Onboarding-notes-22222222222222222222222222222222",
  lastEditedTime: "2026-12-03T12:00:00Z",
  markdown: "Laptops ship on day one.",
};

let deps: ReturnType<typeof fakeDeps>;
let owner: PrivateKeyAccount;
let stranger: PrivateKeyAccount;
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  deps = fakeDeps();
  owner = privateKeyToAccount(generatePrivateKey());
  stranger = privateKeyToAccount(generatePrivateKey());
  deps.ens.setOwner(OWNER_ENS, owner.address);
  deps.notion.validTokens.add(TOKEN);
  deps.notion.pages.set(policyPage.id, policyPage);
  deps.notion.pages.set(notesPage.id, notesPage);
  app = createApp(deps, { now: () => NOW * 1000 });
});

function signed(method: "GET" | "POST" | "PUT", path: string, body?: unknown, signer = owner) {
  return signedRequest(app, method, path, body, signer, NOW);
}

const connectPath = `/v1/owners/${OWNER_ENS}/notion`;
const pagesPath = `/v1/owners/${OWNER_ENS}/notion/pages`;
const importPath = `/v1/owners/${OWNER_ENS}/import/notion`;

async function connect() {
  expect((await signed("PUT", connectPath, { token: TOKEN })).status).toBe(204);
}

describe("PUT /v1/owners/:ens/notion (connect Notion)", () => {
  it("checks the token with Notion and stores it sealed, never in plaintext", async () => {
    const res = await signed("PUT", connectPath, { token: TOKEN });

    expect(res.status).toBe(204);
    expect(res.text).toBe("");
    const stored = deps.chunkService.notionTokens.get(OWNER_ENS)!;
    expect(stored).toBeTruthy();
    expect(stored).not.toContain(TOKEN);
    expect(deps.secrets.open(stored)).toBe(TOKEN);
  });

  it("rejects a token Notion does not accept with 400 and stores nothing", async () => {
    const res = await signed("PUT", connectPath, { token: "ntn_wrong" });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Notion rejected the token/);
    expect(deps.chunkService.notionTokens.size).toBe(0);
  });

  it("rejects a missing token with 400", async () => {
    expect((await signed("PUT", connectPath, {})).status).toBe(400);
  });

  it("rejects unsigned requests with 401 and wallets that don't hold the name with 403", async () => {
    expect((await request(app).put(connectPath).send({ token: TOKEN })).status).toBe(401);
    expect((await signed("PUT", connectPath, { token: TOKEN }, stranger)).status).toBe(403);
    expect(deps.chunkService.notionTokens.size).toBe(0);
  });
});

describe("GET /v1/owners/:ens/notion/pages", () => {
  it("lists the pages shared with the Owner's integration, without the token", async () => {
    await connect();
    const res = await signed("GET", pagesPath);

    expect(res.status).toBe(200);
    expect(res.body.pages).toEqual([
      { id: policyPage.id, title: policyPage.title, url: policyPage.url, lastEditedTime: policyPage.lastEditedTime },
      { id: notesPage.id, title: notesPage.title, url: notesPage.url, lastEditedTime: notesPage.lastEditedTime },
    ]);
    expect(res.text).not.toContain(TOKEN);
  });

  it("returns 400 when Notion is not connected", async () => {
    const res = await signed("GET", pagesPath);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/connect Notion first/);
  });

  it("rejects a wallet that does not hold the name with 403", async () => {
    await connect();
    expect((await signed("GET", pagesPath, undefined, stranger)).status).toBe(403);
  });
});

describe("POST /v1/owners/:ens/import/notion", () => {
  it("imports each selected page as a Slice with the page as its source", async () => {
    await connect();
    const res = await signed("POST", importPath, {
      pageIds: [policyPage.id, notesPage.id],
      tags: ["ops"],
      visibility: "published",
    });

    expect(res.status).toBe(201);
    expect(res.body.slices).toHaveLength(2);
    expect(res.body.slices[0]).toMatchObject({
      slice: {
        owner: OWNER_ENS,
        title: "Travel policy",
        tags: ["ops"],
        visibility: "published",
        source: "notion",
        sourceUrl: policyPage.url,
        sourceUpdatedAt: policyPage.lastEditedTime,
      },
      chunks: 2,
    });
    expect(res.body.slices[1].slice).toMatchObject({ title: "Onboarding notes", sourceUrl: notesPage.url });
    const hits = await deps.chunkService.search([res.body.slices[0].slice.id], "hotels", 5);
    expect(hits.map((h) => h.text)).toEqual(["# Hotels\nUp to 150 USD per night."]);
  });

  it("uses the Owner's source date over the page's last edit when given", async () => {
    await connect();
    const res = await signed("POST", importPath, { pageIds: [notesPage.id], sourceUpdatedAt: "2026-11-01T00:00:00Z" });
    expect(res.status).toBe(201);
    expect(res.body.slices[0].slice).toMatchObject({ sourceUpdatedAt: "2026-11-01T00:00:00Z", visibility: "private", tags: [] });
  });

  it("rejects the whole import with 400 when a page is not shared with the integration, importing nothing", async () => {
    await connect();
    const res = await signed("POST", importPath, { pageIds: [policyPage.id, "33333333-3333-3333-3333-333333333333"] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/33333333-3333-3333-3333-333333333333/);
    expect(deps.chunkService.slices.size).toBe(0);
  });

  it("rejects an empty page with 400", async () => {
    await connect();
    deps.notion.pages.set(notesPage.id, { ...notesPage, markdown: "  " });
    const res = await signed("POST", importPath, { pageIds: [notesPage.id] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Onboarding notes.*no text/);
  });

  it("asks the Owner to reconnect when the stored token can't be opened (SECRETS_KEY changed)", async () => {
    deps.chunkService.notionTokens.set(OWNER_ENS, "v1.AAAA.AAAA.AAAA");
    const res = await signed("POST", importPath, { pageIds: [policyPage.id] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/reconnect Notion/);
  });

  it("returns 400 when Notion is not connected", async () => {
    const res = await signed("POST", importPath, { pageIds: [policyPage.id] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/connect Notion first/);
  });

  it("validates pageIds and the Slice fields with 400", async () => {
    await connect();
    for (const body of [{}, { pageIds: [] }, { pageIds: ["x", 3] }, { pageIds: [policyPage.id], visibility: "everyone" }]) {
      expect((await signed("POST", importPath, body)).status).toBe(400);
    }
  });

  it("rejects a wallet that does not hold the name with 403", async () => {
    await connect();
    expect((await signed("POST", importPath, { pageIds: [policyPage.id] }, stranger)).status).toBe(403);
  });
});

describe("AesGcmSecretBox", () => {
  it("round-trips, uses a fresh IV each time, and refuses tampered ciphertext", () => {
    const a = deps.secrets.seal(TOKEN);
    const b = deps.secrets.seal(TOKEN);
    expect(a).not.toBe(b);
    expect(a.startsWith("v1.")).toBe(true);
    expect(deps.secrets.open(b)).toBe(TOKEN);
    const parts = a.split(".");
    parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith("A") ? "BA" : "AA");
    expect(() => deps.secrets.open(parts.join("."))).toThrow();
  });
});
