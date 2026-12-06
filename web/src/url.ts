/**
 * The href to link to for a Slice source, or null for anything that is not an `http:`/`https:`
 * URL (javascript:, data:, relative, or invalid). Callers render non-links as plain text.
 */
export function httpUrl(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}
