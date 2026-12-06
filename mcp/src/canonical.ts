import { createHash } from "node:crypto";

export const sha256hex = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

/** The string every signed Gateway request signs: `METHOD|path|sha256hex(body)|ts` (ADR-0004, ADR-0010). */
export function canonicalRequest(method: string, path: string, rawBody: string | Buffer, ts: number): string {
  return `${method.toUpperCase()}|${path}|${sha256hex(rawBody)}|${ts}`;
}
