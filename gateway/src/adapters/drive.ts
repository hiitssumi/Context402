// Real Drive adapter: downloads files shared with anyone with the link. No OAuth.
// Only Google URLs built from the link's file id are fetched, never the link itself.
import { ImportError } from "../import-error.js";
import type { Drive, DriveFile } from "./types.js";

/** Largest file we download (the Gateway also caps request bodies at 5mb). */
export const MAX_DRIVE_BYTES = 10 * 1024 * 1024;

const ID = "([A-Za-z0-9_-]{10,})";
const PRIVATE = "Drive link is not shared with anyone with the link (or does not exist)";

/** Where to download a shared link from, or why it can't be used. */
export function downloadUrl(link: string): { url: string; googleDoc: boolean } {
  let u: URL;
  try {
    u = new URL(link);
  } catch {
    throw new ImportError("link must be a Google Drive or Docs URL");
  }
  if (u.protocol !== "https:" || (u.hostname !== "docs.google.com" && u.hostname !== "drive.google.com")) {
    throw new ImportError("link must be a Google Drive or Docs URL");
  }
  const doc = u.pathname.match(new RegExp(`^/document/d/${ID}`));
  if (u.hostname === "docs.google.com") {
    if (!doc) throw new ImportError("only Google Docs are supported from docs.google.com (not Sheets or Slides)");
    return { url: `https://docs.google.com/document/d/${doc[1]}/export?format=txt`, googleDoc: true };
  }
  const id = u.pathname.match(new RegExp(`^/file/d/${ID}`))?.[1] ?? u.searchParams.get("id");
  if (!id || !new RegExp(`^${ID}$`).test(id)) throw new ImportError("link has no Drive file id");
  return { url: `https://drive.google.com/uc?export=download&id=${id}`, googleDoc: false };
}

export class GoogleDrive implements Drive {
  constructor(private fetchFn: typeof fetch = fetch) {}

  async fetchFile(link: string): Promise<DriveFile> {
    const { url, googleDoc } = downloadUrl(link);
    const res = await this.fetchFn(url, { redirect: "follow", signal: AbortSignal.timeout(30_000) });
    const mimeType = (res.headers.get("content-type") ?? "application/octet-stream").split(";")[0].trim().toLowerCase();
    // Private files answer with an error status, a sign-in redirect, or an HTML page instead of the file.
    if ([401, 403, 404].includes(res.status) || new URL(res.url || url).hostname === "accounts.google.com") {
      throw new ImportError(PRIVATE);
    }
    if (!res.ok) throw new Error(`Drive download ${url} → ${res.status}`);
    if (mimeType === "text/html") throw new ImportError(PRIVATE);
    if (Number(res.headers.get("content-length") ?? 0) > MAX_DRIVE_BYTES) throw tooLarge();

    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > MAX_DRIVE_BYTES) throw tooLarge();
    const name = filename(res.headers.get("content-disposition")) ?? "Drive file";
    return { name: googleDoc ? name.replace(/\.txt$/i, "") : name, mimeType, bytes };
  }
}

function tooLarge() {
  return new ImportError(`Drive file is larger than ${MAX_DRIVE_BYTES / 1024 / 1024}MB`);
}

/** File name from a Content-Disposition header (RFC 6266 `filename*` preferred). */
function filename(header: string | null): string | null {
  if (!header) return null;
  const star = header.match(/filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch {
      // fall through to the plain filename
    }
  }
  return header.match(/filename\s*=\s*"([^"]+)"/)?.[1] ?? header.match(/filename\s*=\s*([^;]+)/)?.[1]?.trim() ?? null;
}
