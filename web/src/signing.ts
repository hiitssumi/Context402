import { sha256, toBytes, type Hex } from "viem";

/** A wallet that can sign an EIP-191 message: a viem local account or the connected wallet. */
export interface Signer {
  address: Hex;
  signMessage(args: { message: string }): Promise<Hex>;
}

/** The string every signed Owner request signs: `METHOD|path|sha256hex(body)|ts` (ADR-0004). */
export function canonicalRequest(method: string, path: string, rawBody: string, ts: number): string {
  return `${method.toUpperCase()}|${path}|${sha256(toBytes(rawBody)).slice(2)}|${ts}`;
}

/** A signed request, ready to send: the body in `init.body` is byte-identical to the signed body. */
export interface SignedRequest {
  url: string;
  init: RequestInit;
  message: string;
  ts: number;
}

/**
 * Builds a signed Owner request: signs the canonical string with `personal_sign` (EIP-191)
 * and adds the headers the Gateway verifies (ADR-0004). `path` must include any query string.
 */
export async function signRequest(
  gatewayUrl: string,
  method: string,
  path: string,
  body: unknown,
  signer: Signer,
  nowMs: number = Date.now(),
): Promise<SignedRequest> {
  const rawBody = body === undefined ? "" : JSON.stringify(body);
  const ts = Math.floor(nowMs / 1000);
  const message = canonicalRequest(method, path, rawBody, ts);
  const signature = await signer.signMessage({ message });
  const headers: Record<string, string> = {
    "x-c402-address": signer.address,
    "x-c402-ts": String(ts),
    "x-c402-sig": signature,
  };
  if (body !== undefined) headers["content-type"] = "application/json";
  return {
    url: `${gatewayUrl.replace(/\/+$/, "")}${path}`,
    init: { method: method.toUpperCase(), headers, ...(body === undefined ? {} : { body: rawBody }) },
    message,
    ts,
  };
}
