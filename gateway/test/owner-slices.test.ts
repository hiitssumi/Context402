import { PDFDocument, StandardFonts } from "pdf-lib";
import request from "supertest";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { fakeDeps } from "../src/adapters/fakes.js";
import { InternalHttpError } from "../src/adapters/internal-http.js";
import { canonicalRequest } from "../src/signing.js";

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

async function signed(method: "POST" | "PATCH", path: string, body: unknown, signer = owner, ts = NOW) {
  const raw = JSON.stringify(body);
  const sig = await signer.signMessage({ message: canonicalRequest(method, path, raw, ts) });
  return request(app)
    [method === "POST" ? "post" : "patch"](path)
    .set("content-type", "application/json")
    .set("x-c402-address", signer.address)
    .set("x-c402-ts", String(ts))
    .set("x-c402-sig", sig)
    .send(raw);
}

const paste = {
  title: "Expense policy",
  text: "# Meals\nUp to 40 USD per day.\n\n# Travel\nBook two weeks ahead.",
  tags: ["ops", "finance"],
  visibility: "published",
  sourceUpdatedAt: "2026-12-01T10:00:00Z",
};

describe("POST /v1/owners/:ens/slices (paste import)", () => {
  const path = `/v1/owners/${OWNER_ENS}/slices`;

  it("stores a Slice with its metadata and indexes the text when signed by the Owner wallet", async () => {
    const res = await signed("POST", path, { ...paste, demo: true });

    expect(res.status).toBe(201);
    expect(res.body.slice).toMatchObject({
      owner: OWNER_ENS,
      title: "Expense policy",
      tags: ["ops", "finance"],
      visibility: "published",
      source: "paste",
      sourceUpdatedAt: "2026-12-01T10:00:00Z",
      demo: true,
    });
    expect(res.body.chunks).toBe(2);
    const hits = await deps.chunkService.search([res.body.slice.id], "travel", 5);
    expect(hits.map((h) => h.text)).toEqual(["# Travel\nBook two weeks ahead."]);
  });

  it("returns 502 when the Chunk service's embeddings provider is down", async () => {
    deps.chunkService.failWith = new InternalHttpError(502, "embeddings provider unavailable", "/internal/slices");
    const res = await signed("POST", path, paste);
    expect(res.status).toBe(502);
    expect(res.body).toEqual({ error: "embeddings provider unavailable" });
  });

  it("defaults to a non-demo Private Slice with no source date", async () => {
    const res = await signed("POST", path, { title: "Notes", text: "plain text" });
    expect(res.status).toBe(201);
    expect(res.body.slice).toMatchObject({ visibility: "private", demo: false, sourceUpdatedAt: null, tags: [] });
  });

  it("rejects an unsigned request with 401", async () => {
    const res = await request(app).post(path).send(paste);
    expect(res.status).toBe(401);
    expect(deps.chunkService.slices.size).toBe(0);
  });

  it("rejects a signature over a different body with 401", async () => {
    const sig = await owner.signMessage({ message: canonicalRequest("POST", path, JSON.stringify(paste), NOW) });
    const res = await request(app)
      .post(path)
      .set("x-c402-address", owner.address)
      .set("x-c402-ts", String(NOW))
      .set("x-c402-sig", sig)
      .send({ ...paste, visibility: "private" });
    expect(res.status).toBe(401);
  });

  it.each([
    ["61s old", NOW - 61],
    ["61s in the future", NOW + 61],
  ])("rejects a timestamp %s with 401", async (_label, ts) => {
    const res = await signed("POST", path, paste, owner, ts);
    expect(res.status).toBe(401);
  });

  it("accepts a timestamp within 60s skew", async () => {
    const res = await signed("POST", path, paste, owner, NOW - 60);
    expect(res.status).toBe(201);
  });

  it("rejects a signature that is not from the claimed address with 401", async () => {
    const raw = JSON.stringify(paste);
    const sig = await stranger.signMessage({ message: canonicalRequest("POST", path, raw, NOW) });
    const res = await request(app)
      .post(path)
      .set("content-type", "application/json")
      .set("x-c402-address", owner.address)
      .set("x-c402-ts", String(NOW))
      .set("x-c402-sig", sig)
      .send(raw);
    expect(res.status).toBe(401);
  });

  it("rejects a valid signature from a wallet that does not hold the ENS name with 403", async () => {
    const res = await signed("POST", path, paste, stranger);
    expect(res.status).toBe(403);
    expect(deps.chunkService.slices.size).toBe(0);
  });

  it("normalizes the ENS name before checking ownership and storing", async () => {
    const res = await signed("POST", "/v1/owners/Demo.Context402.eth/slices", paste);
    expect(res.status).toBe(201);
    expect(res.body.slice.owner).toBe(OWNER_ENS);
  });

  it("rejects an ENS name with no owner with 403", async () => {
    const res = await signed("POST", "/v1/owners/nobody.context402.eth/slices", paste);
    expect(res.status).toBe(403);
  });

  it.each([
    ["missing title", { ...paste, title: "" }],
    ["empty text", { ...paste, text: "  " }],
    ["bad visibility", { ...paste, visibility: "public" }],
    ["tags not strings", { ...paste, tags: [1] }],
    ["bad source date", { ...paste, sourceUpdatedAt: "last week" }],
  ])("rejects %s with 400", async (_label, body) => {
    const res = await signed("POST", path, body);
    expect(res.status).toBe(400);
  });
});

describe("PATCH /v1/slices/:id", () => {
  async function createSlice() {
    const res = await signed("POST", `/v1/owners/${OWNER_ENS}/slices`, paste);
    return res.body.slice.id as string;
  }

  it("lets the Owner update tags, visibility, and source date", async () => {
    const id = await createSlice();
    const res = await signed("PATCH", `/v1/slices/${id}`, {
      tags: ["board"],
      visibility: "private",
      sourceUpdatedAt: "2026-12-05T08:30:00Z",
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id,
      title: "Expense policy",
      tags: ["board"],
      visibility: "private",
      sourceUpdatedAt: "2026-12-05T08:30:00Z",
    });
  });

  it("rejects a wallet that does not own the Slice's ENS name with 403", async () => {
    const id = await createSlice();
    const res = await signed("PATCH", `/v1/slices/${id}`, { visibility: "private" }, stranger);
    expect(res.status).toBe(403);
    expect((await deps.chunkService.getSlice(id))?.visibility).toBe("published");
  });

  it("returns 404 for an unknown Slice", async () => {
    const res = await signed("PATCH", "/v1/slices/00000000-0000-0000-0000-000000000000", { tags: [] });
    expect(res.status).toBe(404);
  });

  it("rejects unsigned edits with 401 and bad fields with 400", async () => {
    const id = await createSlice();
    expect((await request(app).patch(`/v1/slices/${id}`).send({ tags: [] })).status).toBe(401);
    expect((await signed("PATCH", `/v1/slices/${id}`, { visibility: "everyone" })).status).toBe(400);
  });
});

/** A real PDF with one page per entry, each page's lines drawn as text. */
async function makePdf(pages: string[][]): Promise<string> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const page = doc.addPage([600, 800]);
    lines.forEach((line, i) => page.drawText(line, { x: 50, y: 750 - i * 20, size: 12, font }));
  }
  return Buffer.from(await doc.save()).toString("base64");
}

describe("POST /v1/owners/:ens/slices (PDF import)", () => {
  const path = `/v1/owners/${OWNER_ENS}/slices`;
  const meta = { title: "Travel policy", tags: ["ops"], visibility: "published", sourceUpdatedAt: "2026-11-30T09:00:00Z" };

  it("extracts the PDF's text from every page and indexes it as a Slice with the Owner's metadata", async () => {
    const pdf = await makePdf([["Book flights two weeks ahead."], ["Economy class only."]]);
    const res = await signed("POST", path, { ...meta, pdf });

    expect(res.status).toBe(201);
    expect(res.body.slice).toMatchObject({ ...meta, owner: OWNER_ENS, source: "pdf", demo: false });
    const [hit] = await deps.chunkService.search([res.body.slice.id], "economy", 5);
    expect(hit.text).toContain("Book flights two weeks ahead.");
    expect(hit.text).toContain("Economy class only.");
  });

  it("rejects a file that is not a PDF with 400", async () => {
    const pdf = Buffer.from("PK\x03\x04 this is a zip, not a pdf").toString("base64");
    const res = await signed("POST", path, { ...meta, pdf });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/not a PDF/);
  });

  it("rejects a corrupt PDF with 400", async () => {
    const pdf = Buffer.from("%PDF-1.7\n garbage that is not a pdf body").toString("base64");
    const res = await signed("POST", path, { ...meta, pdf });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/could not read PDF/);
  });

  it("rejects a PDF with no extractable text (e.g. a scan) with 400", async () => {
    const res = await signed("POST", path, { ...meta, pdf: await makePdf([[]]) });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/no extractable text/);
  });

  it("rejects pdf that is not base64, and sending both or neither of text and pdf, with 400", async () => {
    const pdf = await makePdf([["hello"]]);
    expect((await signed("POST", path, { ...meta, pdf: "not base64!!" })).status).toBe(400);
    expect((await signed("POST", path, { ...meta, pdf, text: "hello" })).body.error).toMatch(/exactly one of text or pdf/);
    expect((await signed("POST", path, meta)).body.error).toMatch(/exactly one of text or pdf/);
  });

  it("accepts line-wrapped base64 and a PDF header after leading bytes", async () => {
    const bytes = Buffer.concat([Buffer.from("\n\n"), Buffer.from(await makePdf([["Wrapped text."]]), "base64")]);
    const pdf = bytes.toString("base64").replace(/.{76}/g, "$&\n");
    const res = await signed("POST", path, { ...meta, pdf });
    expect(res.status).toBe(201);
  });

  it("rejects a body over the size limit with a JSON 413", async () => {
    const res = await request(app).post(path).set("content-type", "application/json").send(JSON.stringify({ pdf: "A".repeat(6_000_000) }));
    expect(res.status).toBe(413);
    expect(res.body.error).toMatch(/too large/);
  });

  it("does not index anything for a rejected PDF", async () => {
    await signed("POST", path, { ...meta, pdf: Buffer.from("nope").toString("base64") });
    expect(deps.chunkService.slices.size).toBe(0);
  });
});
