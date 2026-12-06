import { PDFDocument, StandardFonts } from "pdf-lib";
import request from "supertest";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { fakeDeps } from "../src/adapters/fakes.js";
import { signedRequest } from "./signed.js";

const OWNER_ENS = "demo.context402.eth";
const NOW = 1_765_000_000;
const path = `/v1/owners/${OWNER_ENS}/import/drive`;

const DOC_LINK = "https://docs.google.com/document/d/1DocDocDocDocDocDocDocDoc/edit?usp=sharing";
const TXT_LINK = "https://drive.google.com/file/d/1TxtTxtTxtTxtTxtTxtTxt/view?usp=sharing";
const PDF_LINK = "https://drive.google.com/file/d/1PdfPdfPdfPdfPdfPdfPdf/view?usp=sharing";
const ZIP_LINK = "https://drive.google.com/file/d/1ZipZipZipZipZipZipZip/view?usp=sharing";
const DOC_URL = "https://docs.google.com/document/d/1DocDocDocDocDocDocDocDoc";

let deps: ReturnType<typeof fakeDeps>;
let owner: PrivateKeyAccount;
let app: ReturnType<typeof createApp>;

async function pdfBytes(lines: string[]): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([600, 800]);
  lines.forEach((line, i) => page.drawText(line, { x: 50, y: 750 - i * 20, size: 12, font }));
  return Buffer.from(await doc.save());
}

beforeEach(async () => {
  deps = fakeDeps();
  owner = privateKeyToAccount(generatePrivateKey());
  deps.ens.setOwner(OWNER_ENS, owner.address);
  deps.drive.files.set(DOC_LINK, {
    name: "Expense policy",
    mimeType: "text/plain",
    bytes: Buffer.from("\uFEFF# Meals\nUp to 40 USD per day.\n\n# Travel\nEconomy only."),
    url: DOC_URL,
  });
  deps.drive.files.set(TXT_LINK, { name: "faq.md", mimeType: "text/markdown", bytes: Buffer.from("Laptops ship on day one."), url: "https://drive.google.com/file/d/1TxtTxtTxtTxtTxtTxtTxt" });
  deps.drive.files.set(PDF_LINK, { name: "handbook.pdf", mimeType: "application/pdf", bytes: await pdfBytes(["Badges at reception."]), url: "https://drive.google.com/file/d/1PdfPdfPdfPdfPdfPdfPdf" });
  deps.drive.files.set(ZIP_LINK, { name: "archive.zip", mimeType: "application/zip", bytes: Buffer.from("PK.."), url: "https://drive.google.com/file/d/1ZipZipZipZipZipZipZip" });
  app = createApp(deps, { now: () => NOW * 1000 });
});

function signed(body: unknown, signer = owner) {
  return signedRequest(app, "POST", path, body, signer, NOW);
}

describe("POST /v1/owners/:ens/import/drive", () => {
  it("imports a shared Google Doc as a Slice with the canonical link as its source", async () => {
    const res = await signed({ link: DOC_LINK, tags: ["ops"], visibility: "published", sourceUpdatedAt: "2026-12-01T10:00:00Z" });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      slice: {
        owner: OWNER_ENS,
        title: "Expense policy",
        tags: ["ops"],
        visibility: "published",
        source: "drive",
        sourceUrl: DOC_URL,
        sourceUpdatedAt: "2026-12-01T10:00:00Z",
      },
      chunks: 2,
    });
    const hits = await deps.chunkService.search([res.body.slice.id], "meals travel", 5);
    expect(hits.map((h) => h.text)).toEqual(["# Meals\nUp to 40 USD per day.", "# Travel\nEconomy only."]); // BOM stripped
  });

  it("imports a shared text file, using the Owner's title when given", async () => {
    const res = await signed({ link: TXT_LINK, title: "Onboarding FAQ" });
    expect(res.status).toBe(201);
    expect(res.body.slice).toMatchObject({ title: "Onboarding FAQ", source: "drive", visibility: "private", tags: [], sourceUpdatedAt: null });
  });

  it("imports a shared PDF by extracting its text", async () => {
    const res = await signed({ link: PDF_LINK });
    expect(res.status).toBe(201);
    expect(res.body.slice.title).toBe("handbook.pdf");
    const [hit] = await deps.chunkService.search([res.body.slice.id], "badges", 5);
    expect(hit.text).toContain("Badges at reception.");
  });

  it("rejects a private link with a clear 400", async () => {
    const res = await signed({ link: "https://drive.google.com/file/d/1PrivatePrivatePrivate/view" });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/not shared with anyone with the link/);
    expect(deps.chunkService.slices.size).toBe(0);
  });

  it("rejects a file type other than Docs, text, or PDF with 400", async () => {
    const res = await signed({ link: ZIP_LINK });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/application\/zip.*not supported/);
  });

  it("rejects an empty file with 400", async () => {
    deps.drive.files.set(TXT_LINK, { name: "empty.txt", mimeType: "text/plain", bytes: Buffer.from(" \n "), url: "https://drive.google.com/file/d/1TxtTxtTxtTxtTxtTxtTxt" });
    const res = await signed({ link: TXT_LINK });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/empty/);
  });

  it("validates link and the Slice fields with 400", async () => {
    for (const body of [{}, { link: 3 }, { link: DOC_LINK, visibility: "everyone" }, { link: DOC_LINK, title: "  " }]) {
      expect((await signed(body)).status).toBe(400);
    }
  });

  it("rejects unsigned requests with 401 and wallets that don't hold the name with 403", async () => {
    expect((await request(app).post(path).send({ link: DOC_LINK })).status).toBe(401);
    const stranger = privateKeyToAccount(generatePrivateKey());
    expect((await signed({ link: DOC_LINK }, stranger)).status).toBe(403);
    expect(deps.chunkService.slices.size).toBe(0);
  });
});
