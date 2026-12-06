import { PublicKey } from "@hashgraph/sdk";
import type { NextFunction, Response } from "express";
import type { MirrorNode } from "./adapters/types.js";
import { UpstreamError } from "./errors.js";
import { canonicalRequest, MAX_SKEW_SECONDS, type RawBodyRequest } from "./signing.js";

const ACCOUNT = /^\d+\.\d+\.\d+$/;
const HEX = /^(0x)?([0-9a-fA-F]{2})+$/;

/**
 * Express middleware: verifies a caller's Hedera-key signature (ADR-0010) over the canonical
 * request, using the account's key from the mirror node, and sets `res.locals.account`.
 * With `optional`, a request carrying no signature headers passes as an Outside Agent (account null).
 */
export function hederaSignature(mirror: MirrorNode, now: () => number, { optional = false } = {}) {
  return async (req: RawBodyRequest, res: Response, next: NextFunction) => {
    const account = req.get("x-c402-account");
    const tsHeader = req.get("x-c402-ts");
    const sig = req.get("x-c402-sig");
    if (optional && account === undefined && tsHeader === undefined && sig === undefined) {
      res.locals.account = null;
      return next();
    }
    const ts = Number(tsHeader);
    if (!account || !ACCOUNT.test(account) || !Number.isInteger(ts) || !sig || !HEX.test(sig)) {
      return void res.status(401).json({ error: "signed request required (x-c402-account, x-c402-ts, x-c402-sig)" });
    }
    if (Math.abs(now() / 1000 - ts) > MAX_SKEW_SECONDS) {
      return void res.status(401).json({ error: "request timestamp outside allowed skew" });
    }
    let key: Awaited<ReturnType<MirrorNode["getAccountKey"]>>;
    try {
      key = await mirror.getAccountKey(account);
    } catch (err) {
      return next(new UpstreamError("mirror node", err));
    }
    const message = Buffer.from(canonicalRequest(req.method, req.originalUrl, req.rawBody ?? "", ts));
    if (!key || !verify(key, message, Buffer.from(sig.replace(/^0x/, ""), "hex"))) {
      return void res.status(401).json({ error: "invalid signature" });
    }
    res.locals.account = account;
    next();
  };
}

function verify(key: { type: "ED25519" | "ECDSA_SECP256K1"; key: string }, message: Buffer, sig: Buffer): boolean {
  try {
    const pub = key.type === "ED25519" ? PublicKey.fromStringED25519(key.key) : PublicKey.fromStringECDSA(key.key);
    return pub.verify(message, sig);
  } catch {
    return false;
  }
}
