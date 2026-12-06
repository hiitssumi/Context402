import { describe, expect, it } from "vitest";
import { GoogleDrive, MAX_DRIVE_BYTES, parseDriveLink } from "../src/adapters/drive.js";
import { ImportError } from "../src/import-error.js";

// The real Drive adapter, with fetch stubbed.

const ID = "1AbCdEfGhIjKlMnOpQrStUv";
const FILE_LINK = `https://drive.google.com/file/d/${ID}/view?usp=sharing`;
const DOWNLOAD = `https://drive.google.com/uc?export=download&id=${ID}`;
const EXPORT = `https://docs.google.com/document/d/${ID}/export?format=txt`;

interface Reply {
  body?: string | Buffer | ReadableStream;
  status?: number;
  headers?: Record<string, string>;
  redirect?: string; // answer 302 to this Location
}

/** A fetch stub answering each requested URL from `replies` (default: 404). */
function driveWith(replies: Record<string, Reply>) {
  const calls: string[] = [];
  const fetchFn = (async (url: string) => {
    calls.push(url);
    const r = replies[url] ?? { status: 404 };
    if (r.redirect) return new Response(null, { status: 302, headers: { location: r.redirect } });
    const body = typeof r.body === "string" || r.body instanceof ReadableStream ? r.body : r.body && new Uint8Array(r.body);
    return new Response(body ?? null, { status: r.status ?? 200, headers: r.headers });
  }) as unknown as typeof fetch;
  return { drive: new GoogleDrive(fetchFn), calls };
}

/** A body of `n` bytes with no content-length (chunked). */
function chunked(n: number): ReadableStream {
  let sent = 0;
  return new ReadableStream({
    pull(c) {
      const size = Math.min(1024 * 1024, n - sent);
      if (size <= 0) return c.close();
      sent += size;
      c.enqueue(new Uint8Array(size));
    },
  });
}

describe("parseDriveLink", () => {
  it("takes the file id from Docs and Drive links and gives a canonical link", () => {
    for (const link of [`https://docs.google.com/document/d/${ID}/edit?usp=sharing`, `https://docs.google.com/document/u/0/d/${ID}/edit`]) {
      expect(parseDriveLink(link)).toEqual({ id: ID, googleDoc: true, canonical: `https://docs.google.com/document/d/${ID}` });
    }
    for (const link of [FILE_LINK, `https://drive.google.com/open?id=${ID}`, `https://drive.google.com/uc?id=${ID}&export=download`]) {
      expect(parseDriveLink(link)).toEqual({ id: ID, googleDoc: false, canonical: `https://drive.google.com/file/d/${ID}` });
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
      `https://drive.google.com/open?id=${ID}%26x=1`,
    ]) {
      expect(() => parseDriveLink(link), link).toThrow(ImportError);
    }
  });
});

describe("GoogleDrive.fetchFile", () => {
  it("returns a shared PDF with its name from Content-Disposition and the canonical link", async () => {
    const USERCONTENT = `https://drive.usercontent.google.com/download?id=${ID}&export=download`;
    const { drive, calls } = driveWith({
      [DOWNLOAD]: { redirect: USERCONTENT },
      [USERCONTENT]: {
        body: "%PDF-1.7 ...",
        headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="handbook.pdf"; filename*=UTF-8''hand%20book.pdf` },
      },
    });
    const file = await drive.fetchFile(FILE_LINK);
    expect(calls).toEqual([DOWNLOAD, USERCONTENT]);
    expect(file).toMatchObject({ name: "hand book.pdf", mimeType: "application/pdf", url: `https://drive.google.com/file/d/${ID}` });
    expect(file.bytes.toString()).toBe("%PDF-1.7 ...");
  });

  it("guesses the type from the file name when Drive says application/octet-stream", async () => {
    const { drive } = driveWith({
      [DOWNLOAD]: { body: "# FAQ", headers: { "content-type": "application/octet-stream", "content-disposition": `attachment; filename="faq.md"` } },
    });
    expect((await drive.fetchFile(FILE_LINK)).mimeType).toBe("text/markdown");
  });

  it("names an exported Google Doc after the doc, without the .txt", async () => {
    const { drive } = driveWith({
      [EXPORT]: { body: "Body", headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": `attachment; filename="Expense policy.txt"` } },
    });
    expect(await drive.fetchFile(`https://docs.google.com/document/d/${ID}/edit`)).toMatchObject({ name: "Expense policy", mimeType: "text/plain" });
  });

  it("exports a native Google Doc shared by a drive.google.com link", async () => {
    const { drive, calls } = driveWith({
      [DOWNLOAD]: { body: "<html>can't download</html>", headers: { "content-type": "text/html" } },
      [EXPORT]: { body: "Doc text", headers: { "content-type": "text/plain", "content-disposition": `attachment; filename="Policy.txt"` } },
    });
    expect(await drive.fetchFile(FILE_LINK)).toMatchObject({ name: "Policy", mimeType: "text/plain" });
    expect(calls).toEqual([DOWNLOAD, EXPORT]);
  });

  it("reports a private link: sign-in redirect, error status, or a web page instead of the file", async () => {
    const login = { redirect: "https://accounts.google.com/ServiceLogin?continue=x" };
    for (const replies of <Record<string, Reply>[]>[
      { [DOWNLOAD]: login, [EXPORT]: login },
      { [DOWNLOAD]: { status: 403 } },
      {},
      { [DOWNLOAD]: { body: "<html>request access</html>", headers: { "content-type": "text/html; charset=utf-8" } } },
    ]) {
      await expect(driveWith(replies).drive.fetchFile(FILE_LINK)).rejects.toThrow(/not shared with anyone with the link/);
    }
  });

  it("says so when Drive's virus-scan page stands in for a large file", async () => {
    const page = { body: "<html>Google Drive can't scan this file for viruses.</html>", headers: { "content-type": "text/html" } };
    await expect(driveWith({ [DOWNLOAD]: page }).drive.fetchFile(FILE_LINK)).rejects.toThrow(/too large for Drive's virus scan/);
  });

  it("refuses a file over the size limit, with or without a content-length", async () => {
    const declared = { body: "x", headers: { "content-type": "text/plain", "content-length": String(MAX_DRIVE_BYTES + 1) } };
    await expect(driveWith({ [DOWNLOAD]: declared }).drive.fetchFile(FILE_LINK)).rejects.toThrow(/larger than 10MB/);
    const streamed = { body: chunked(MAX_DRIVE_BYTES + 1), headers: { "content-type": "text/plain" } };
    await expect(driveWith({ [DOWNLOAD]: streamed }).drive.fetchFile(FILE_LINK)).rejects.toThrow(/larger than 10MB/);
  });

  it("never follows a redirect off Google, and lets other Drive failures through as errors (500)", async () => {
    const { drive, calls } = driveWith({ [DOWNLOAD]: { redirect: "http://169.254.169.254/latest/meta-data" } });
    await expect(drive.fetchFile(FILE_LINK)).rejects.toThrow(/off Google/);
    expect(calls).toEqual([DOWNLOAD]);
    await expect(driveWith({ [DOWNLOAD]: { status: 500 } }).drive.fetchFile(FILE_LINK)).rejects.not.toBeInstanceOf(ImportError);
  });
});
