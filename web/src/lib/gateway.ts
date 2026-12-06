// Calls to the Gateway's /v1 API, signed by the Owner wallet (ADR-0004).

/** Anything that signs an EIP-191 message: a viem account or a wallet client bound to one. */
export interface Signer {
  address: `0x${string}`;
  signMessage(args: { message: string }): Promise<`0x${string}`>;
}

/** `METHOD|path|sha256hex(body)|ts`: the string the Gateway verifies. */
export async function canonicalRequest(method: string, path: string, body: string, ts: number): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${method.toUpperCase()}|${path}|${hex}|${ts}`;
}

export async function signedHeaders(signer: Signer, method: string, path: string, body: string, ts = Math.floor(Date.now() / 1000)) {
  const signature = await signer.signMessage({ message: await canonicalRequest(method, path, body, ts) });
  return { "x-c402-address": signer.address, "x-c402-ts": String(ts), "x-c402-sig": signature } as Record<string, string>;
}

/** A Gateway request signed by `signer`; throws the Gateway's error message on a non-2xx answer. */
export async function gateway<T>(signer: Signer, method: string, path: string, body?: unknown): Promise<T> {
  const raw = body === undefined ? "" : JSON.stringify(body);
  const headers = await signedHeaders(signer, method, path, raw);
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : raw });
  const out = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error((out as { error?: string } | null)?.error ?? `Gateway answered ${res.status}`);
  return out as T;
}

export type Visibility = "private" | "published";

/** A Slice as the Owner's dashboard sees it (no text). */
export interface Slice {
  id: string;
  owner: string;
  title: string;
  tags: string[];
  visibility: Visibility;
  source: "paste" | "pdf" | "notion" | "drive";
  sourceUrl: string | null;
  sourceUpdatedAt: string | null;
  demo: boolean;
}
