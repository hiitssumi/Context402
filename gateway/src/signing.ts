import { createHash } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { isAddress, isHex, verifyMessage } from "viem";

/** Allowed clock skew between a signed request's timestamp and the Gateway clock. */
export const MAX_SKEW_SECONDS = 60;

export const sha256hex = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

/** The string every signed request signs: `METHOD|path|sha256hex(body)|ts` (ADR-0004). */
export function canonicalRequest(method: string, path: string, rawBody: string | Buffer, ts: number): string {
  return `${method.toUpperCase()}|${path}|${sha256hex(rawBody)}|${ts}`;
}

/** Raw request body captured by the JSON parser (needed to verify signatures). */
export type RawBodyRequest = Request & { rawBody?: Buffer };

/**
 * Express middleware: verifies an EIP-191 signature by `x-c402-address` over the canonical
 * request and stores that address in `res.locals.signer`. Missing, stale, or invalid → 401.
 */
export function requireEvmSignature(now: () => number) {
  return async (req: RawBodyRequest, res: Response, next: NextFunction) => {
    const ts = Number(req.get("x-c402-ts"));
    const sig = req.get("x-c402-sig");
    const address = req.get("x-c402-address");
    if (!Number.isInteger(ts) || !sig || !isHex(sig) || !address || !isAddress(address)) {
      return void res.status(401).json({ error: "signed request required (x-c402-address, x-c402-ts, x-c402-sig)" });
    }
    if (Math.abs(now() / 1000 - ts) > MAX_SKEW_SECONDS) {
      return void res.status(401).json({ error: "request timestamp outside allowed skew" });
    }
    const message = canonicalRequest(req.method, req.originalUrl, req.rawBody ?? "", ts);
    const valid = await verifyMessage({ address, message, signature: sig }).catch(() => false);
    if (!valid) return void res.status(401).json({ error: "invalid signature" });
    res.locals.signer = address;
    next();
  };
}
