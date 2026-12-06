import { describe, expect, it } from "vitest";
import { downloadUrl, GoogleDrive, MAX_DRIVE_BYTES } from "../src/adapters/drive.js";
import { ImportError } from "../src/import-error.js";

// The real Drive adapter, with fetch stubbed.

const ID = "1AbCdEfGhIjKlMnOpQrStUv";

function respond(body: string | Buffer, init: { status?: number; headers?: Record<string, string>; url?: string } = {}) {
  const calls: string[] = [];
  const fetchFn = (async (url: string) => {
    calls.push(url);
    const res = new Response(typeof body === "string" ? body : new Uint8Array(body), { status: init.status ?? 200, headers: init.headers });
    Object.defineProperty(res, "url", { value: init.url ?? url });
    return res;
  }) as unknown as typeof fetch;
  return { drive: new GoogleDrive(fetchFn), calls };
}

describe("downloadUrl", () => {
  it("exports a Google Doc as text and downloads Drive files by id", () => {
    expect(downloadUrl(`https://docs.google.com/document/d/${ID}/edit?usp=sharing`)).toEqual({
      url: `https://docs.google.com/document/d/${ID}/export?format=txt`,
      googleDoc: true,
    });
    for (const link of [
      `https://drive.google.com/file/d/${ID}/view?usp=sharing`,
      `https://drive.google.com/open?id=${ID}`,
      `https://drive.google.com/uc?id=${ID}&export=download`,
    ]) {
      expect(downloadUrl(link)).toEqual({ url: `https://drive.google.com/uc?export=download&id=${ID}`, googleDoc: false });
    }
  });

  it("refuses anything that is not a Google Drive or Docs link, so no other URL is ever fetched", () => {
    for (const link of [
      "not a url",
      `http://drive.google.com/file/d/${ID}/view`,
      `https://evil.example/file/d/${ID}/view`,
      `https://drive.google.com.evil.example/file/d/${ID}`,
      "https://drive.google.com/drive/folders/abc",
      `https://docs.google.com/spreadsheets/d/${ID}/edit`,
    ]) {
      expect(() => downloadUrl(link), link).toThrow(ImportError);
    }
  });
});

describe("GoogleDrive.fetchFile", () => {
  const fileLink = `https://drive.google.com/file/d/${ID}/view`;

  it("returns a shared PDF with its name from Content-Disposition", async () => {
    const { drive, calls } = respond(Buffer.from("%PDF-1.7 ..."), {
      headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="handbook.pdf"; filename*=UTF-8''hand%20book.pdf` },
    });
    const file = await drive.fetchFile(fileLink);
    expect(calls).toEqual([`https://drive.google.com/uc?export=download&id=${ID}`]);
    expect(file).toMatchObject({ name: "hand book.pdf", mimeType: "application/pdf" });
    expect(file.bytes.toString()).toBe("%PDF-1.7 ...");
  });

  it("names an exported Google Doc after the doc, without the .txt", async () => {
    const { drive } = respond("Body", {
      headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": `attachment; filename="Expense policy.txt"` },
    });
    expect(await drive.fetchFile(`https://docs.google.com/document/d/${ID}/edit`)).toMatchObject({
      name: "Expense policy",
      mimeType: "text/plain",
    });
  });

  it("reports a private link: sign-in redirect, error status, or an HTML page instead of the file", async () => {
    const cases = [
      respond("<html>sign in</html>", { headers: { "content-type": "text/html" }, url: "https://accounts.google.com/ServiceLogin" }),
      respond("", { status: 403 }),
      respond("", { status: 404 }),
      respond("<html>request access</html>", { headers: { "content-type": "text/html; charset=utf-8" } }),
    ];
    for (const { drive } of cases) {
      await expect(drive.fetchFile(fileLink)).rejects.toThrow(/not shared with anyone with the link/);
    }
  });

  it("refuses a file over the size limit", async () => {
    const { drive } = respond("x", { headers: { "content-type": "text/plain", "content-length": String(MAX_DRIVE_BYTES + 1) } });
    await expect(drive.fetchFile(fileLink)).rejects.toThrow(/larger than 10MB/);
  });

  it("lets other Drive failures through as errors (500, not a 400)", async () => {
    const { drive } = respond("", { status: 500 });
    await expect(drive.fetchFile(fileLink)).rejects.not.toBeInstanceOf(ImportError);
  });
});
