// Real Drive adapter: downloads files shared with anyone with the link. No OAuth.
// Only Google URLs built from the link's file id are fetched, never the link itself.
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

export class GoogleDrive implements Drive {
  constructor(private fetchFn: typeof fetch = fetch) {}

  async fetchFile(link: string): Promise<DriveFile> {
    const target = parseDriveLink(link);
    try {
      if (target.googleDoc) return await this.download(docExportUrl(target.id), target, true);
      try {
        return await this.download(fileDownloadUrl(target.id), target, false);
      } catch (err) {
        // A native Google Doc shared by a drive.google.com link can't be downloaded, only exported.
        if (!(err instanceof WebPageError)) throw err;
        return await this.download(docExportUrl(target.id), target, true).catch(() => Promise.reject(err));
      }
    } catch (err) {
      throw err instanceof WebPageError ? err.asImportError() : err;
    }
  }

  private async download(url: string, target: DriveTarget, googleDoc: boolean): Promise<DriveFile> {
    const res = await this.fetchFn(url, { redirect: "follow", signal: AbortSignal.timeout(30_000) });
    const finalHost = new URL(res.url || url).hostname;
    if ([401, 403, 404].includes(res.status) || finalHost === "accounts.google.com") throw new ImportError(NOT_SHARED);
    if (!finalHost.endsWith(".google.com") && !finalHost.endsWith(".googleusercontent.com")) {
      throw new Error(`Drive download redirected off Google: ${finalHost}`);
    }
    if (!res.ok) throw new Error(`Drive download ${url} → ${res.status}`);

    const name = (filename(res.headers.get("content-disposition")) ?? "Drive file").slice(0, 200);
    let mimeType = (res.headers.get("content-type") ?? "application/octet-stream").split(";")[0].trim().toLowerCase();
    if (mimeType === "text/html") throw new WebPageError(await peek(res, 64 * 1024));
    if (mimeType === "application/octet-stream") mimeType = BY_EXTENSION[name.split(".").pop()?.toLowerCase() ?? ""] ?? mimeType;

    const bytes = await readCapped(res, MAX_DRIVE_BYTES);
    return { name: googleDoc ? name.replace(/\.txt$/i, "") : name, mimeType, bytes, url: target.canonical };
  }
}

/** Drive answered with a web page instead of the file. */
class WebPageError extends Error {
  constructor(private page: Buffer) {
    super("Drive returned a web page instead of the file");
  }

  asImportError(): ImportError {
    // Files too large for Drive's virus scan get a confirmation page we do not click through.
    if (/virus/i.test(this.page.toString("utf8"))) return new ImportError("Drive file is too large for Drive's virus scan to download");
    return new ImportError(`${NOT_SHARED}; Drive returned a web page instead of the file`);
  }
}

/** Reads the body, refusing more than `max` bytes even without a content-length. */
async function readCapped(res: Response, max: number): Promise<Buffer> {
  if (!res.body) return Buffer.alloc(0);
  if (Number(res.headers.get("content-length") ?? 0) > max) {
    await res.body.cancel();
    throw tooLarge();
  }
  const parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.byteLength;
    if (size > max) throw tooLarge(); // leaving the loop cancels the stream
    parts.push(Buffer.from(chunk));
  }
  return Buffer.concat(parts);
}

/** The first ~`n` bytes of the body; the rest is dropped. */
async function peek(res: Response, n: number): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of res.body ?? []) {
    parts.push(Buffer.from(chunk));
    if ((size += chunk.byteLength) >= n) break;
  }
  return Buffer.concat(parts);
}

function tooLarge() {
  return new ImportError(`Drive file is larger than ${MAX_DRIVE_BYTES / 1024 / 1024}MB`);
}

/** File name from a Content-Disposition header (RFC 6266 `filename*` preferred). */
function filename(header: string | null): string | null {
  if (!header) return null;
  const star = header.match(/filename\*\s*=\s*utf-8''([^;]+)/i);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch {
      // fall through to the plain filename
    }
  }
  return header.match(/filename\s*=\s*"([^"]+)"/)?.[1] ?? header.match(/filename\s*=\s*([^;]+)/)?.[1]?.trim() ?? null;
}
