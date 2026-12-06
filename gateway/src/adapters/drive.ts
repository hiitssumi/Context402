// Real Drive adapter: downloads files shared with anyone with the link. No OAuth.
// Only Google URLs built from the link's file id are fetched, never the link itself.
import { parse as parseContentDisposition } from "content-disposition";
import { ImportError } from "../import-error.js";
import type { Drive, DriveFile } from "./types.js";

/** Largest file we download. */
export const MAX_DRIVE_BYTES = 10 * 1024 * 1024;
export const NOT_SHARED = "Drive link is not shared with anyone with the link (or does not exist)";

const FILE_ID = /^[A-Za-z0-9_-]{10,}$/;
/** Types guessed from the file name when Drive only says application/octet-stream. */
const BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  txt: "text/plain",
  md: "text/markdown",
  markdown: "text/markdown",
  csv: "text/csv",
};

export interface DriveTarget {
  id: string;
  googleDoc: boolean;
  /** Canonical link stored as the Slice's sourceUrl (no query, port, or userinfo). */
  canonical: string;
}

/** Parses a shared link into a file id; refuses anything that is not a Drive or Docs link. */
export function parseDriveLink(link: string): DriveTarget {
  let u: URL;
  try {
    u = new URL(link);
  } catch {
    throw new ImportError("link must be a Google Drive or Docs URL");
  }
  if (u.protocol !== "https:" || (u.hostname !== "docs.google.com" && u.hostname !== "drive.google.com")) {
    throw new ImportError("link must be a Google Drive or Docs URL");
  }
  if (u.hostname === "docs.google.com") {
    const id = u.pathname.match(/^\/document\/(?:u\/\d+\/)?d\/([^/]+)/)?.[1];
    if (!id || !FILE_ID.test(id)) throw new ImportError("only Google Docs are supported from docs.google.com (not Sheets or Slides)");
    return { id, googleDoc: true, canonical: `https://docs.google.com/document/d/${id}` };
  }
  const id = u.pathname.match(/^\/file\/(?:u\/\d+\/)?d\/([^/]+)/)?.[1] ?? u.searchParams.get("id");
  if (!id || !FILE_ID.test(id)) throw new ImportError("link has no Drive file id");
  return { id, googleDoc: false, canonical: `https://drive.google.com/file/d/${id}` };
}

const docExportUrl = (id: string) => `https://docs.google.com/document/d/${id}/export?format=txt`;
const fileDownloadUrl = (id: string) => `https://drive.google.com/uc?export=download&id=${id}`;
const MAX_REDIRECTS = 5;

/** Drive answered with a web page instead of the file. */
type WebPage = { webPage: "virus-scan" | "other" };

export class GoogleDrive implements Drive {
  constructor(private fetchFn: typeof fetch = fetch) {}

  async fetchFile(link: string): Promise<DriveFile> {
    const target = parseDriveLink(link);
    if (target.googleDoc) return fileOrFail(await this.download(docExportUrl(target.id), target, true));

    const file = await this.download(fileDownloadUrl(target.id), target, false);
    if (!("webPage" in file)) return file;
    if (file.webPage === "other") {
      // A native Google Doc shared by a drive.google.com link can't be downloaded, only exported.
      const doc = await this.download(docExportUrl(target.id), target, true).catch(() => null);
      if (doc && !("webPage" in doc)) return doc;
    }
    return fileOrFail(file);
  }

  private async download(url: string, target: DriveTarget, asDoc: boolean): Promise<DriveFile | WebPage> {
    const res = await this.get(url);
    try {
      if ([401, 403, 404].includes(res.status)) throw new ImportError(NOT_SHARED);
      if (!res.ok) throw new Error(`Drive download ${url} → ${res.status}`);
      let name = (res.headers.get("content-disposition") && attachmentName(res.headers.get("content-disposition")!)) || "Drive file";
      name = (asDoc ? name.replace(/\.txt$/i, "") : name).slice(0, 200);
      let mimeType = (res.headers.get("content-type") ?? "application/octet-stream").split(";")[0].trim().toLowerCase();
      if (mimeType === "text/html") {
        // Files too large for Drive's virus scan get a confirmation page we do not click through.
        const page = await readCapped(res, 64 * 1024, { truncate: true });
        return { webPage: /virus/i.test(page.toString("utf8")) ? "virus-scan" : "other" };
      }
      if (mimeType === "application/octet-stream") mimeType = BY_EXTENSION[name.split(".").pop()?.toLowerCase() ?? ""] ?? mimeType;
      return { name, mimeType, bytes: await readCapped(res, MAX_DRIVE_BYTES), url: target.canonical };
    } finally {
      await res.body?.cancel().catch(() => {}); // no-op once fully read
    }
  }

  /** GET following redirects only to Google hosts; a sign-in redirect means the file is private. */
  private async get(url: string): Promise<Response> {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await this.fetchFn(url, { redirect: "manual", signal: AbortSignal.timeout(30_000) });
      const location = res.headers.get("location");
      if (res.status < 300 || res.status >= 400 || !location) return res;
      await res.body?.cancel().catch(() => {});
      const next = new URL(location, url);
      if (next.hostname === "accounts.google.com") throw new ImportError(NOT_SHARED);
      if (next.protocol !== "https:" || !(next.hostname.endsWith(".google.com") || next.hostname.endsWith(".googleusercontent.com"))) {
        throw new Error(`Drive download redirected off Google: ${next.hostname}`);
      }
      url = next.href;
    }
    throw new Error("Drive download: too many redirects");
  }
}

function fileOrFail(file: DriveFile | WebPage): DriveFile {
  if (!("webPage" in file)) return file;
  if (file.webPage === "virus-scan") throw new ImportError("Drive file is too large for Drive's virus scan to download");
  throw new ImportError(`${NOT_SHARED}; Drive returned a web page instead of the file`);
}

/**
 * Reads the body, refusing more than `max` bytes even without a content-length;
 * with `truncate`, returns the first ~`max` bytes instead.
 */
async function readCapped(res: Response, max: number, { truncate = false } = {}): Promise<Buffer> {
  if (!truncate && Number(res.headers.get("content-length") ?? 0) > max) throw tooLarge();
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body ?? []) {
    parts.push(chunk);
    if ((size += chunk.byteLength) > max) {
      if (truncate) break;
      throw tooLarge(); // leaving the loop cancels the stream
    }
  }
  return Buffer.concat(parts);
}

function tooLarge() {
  return new ImportError(`Drive file is larger than ${MAX_DRIVE_BYTES / 1024 / 1024}MB`);
}

/** File name from a Content-Disposition header, or null if it can't be parsed. */
function attachmentName(header: string): string | null {
  try {
    return parseContentDisposition(header).parameters.filename ?? null;
  } catch {
    return null;
  }
}
