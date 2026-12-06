import { PublicKey } from "@hashgraph/sdk";
import type { NextFunction, Response } from "express";
import { isHederaAccount, type AccountKey, type MirrorNode } from "./adapters/types.js";
import { UpstreamError } from "./errors.js";
import { canonicalRequest, MAX_SKEW_SECONDS, sha256hex, type RawBodyRequest } from "./signing.js";

const HEX = /^(0x)?([0-9a-fA-F]{2})+$/;

/**
 * Express middleware: verifies a caller's Hedera-key signature (ADR-0010) over the canonical
 * request, using the account's key from the mirror node, and sets `res.locals.account`.
 * With `optional`, a request carrying no signature headers passes as an Outside Agent (account null).
 * Otherwise each signed request is accepted once: a replay inside the skew window gets 401, so a
 * captured request can't be re-sent to make the Gateway pay for more HCS writes.
 */
export function hederaSignature(mirror: MirrorNode, now: () => number, { optional = false } = {}) {
  /** Accepted request → when it falls out of the skew window (ms). */
  const seen = new Map<string, number>();
  return async (req: RawBodyRequest, res: Response, next: NextFunction) => {
    const account = req.get("x-c402-account");
    const tsHeader = req.get("x-c402-ts");
    const sig = req.get("x-c402-sig");
    if (optional && account === undefined && tsHeader === undefined && sig === undefined) {
      res.locals.account = null;
      return next();
    }
    const ts = Number(tsHeader);
    if (!account || !isHederaAccount(account) || !Number.isInteger(ts) || !sig || !HEX.test(sig)) {
      return void res.status(401).json({ error: "signed request required (x-c402-account, x-c402-ts, x-c402-sig)" });
    }
    if (Math.abs(now() / 1000 - ts) > MAX_SKEW_SECONDS) {
      return void res.status(401).json({ error: "request timestamp outside allowed skew" });
    }
    let key: AccountKey | null;
    try {
      key = await mirror.getAccountKey(account);
    } catch (err) {
      return next(new UpstreamError("mirror node", err));
    }
    const message = Buffer.from(canonicalRequest(req.method, req.originalUrl, req.rawBody ?? "", ts));
    if (!key || !verify(key, message, Buffer.from(sig.replace(/^0x/, ""), "hex"))) {
      return void res.status(401).json({ error: "invalid signature" });
    }
    if (!optional) {
      // Keyed by what was signed, not the signature bytes (ECDSA signatures are malleable), plus any
      // x402 payment: the paid retry of a 402 repeats the signed request (ADR-0011).
      const id = `${account}|${message}|${sha256hex(req.get("payment-signature") ?? "")}`;
      // Entries go in roughly in expiry order: drop expired ones from the front.
      for (const [k, until] of seen) {
        if (until >= now()) break;
        seen.delete(k);
      }
      if (seen.has(id)) return void res.status(401).json({ error: "request already used; sign it again" });
      seen.set(id, (ts + MAX_SKEW_SECONDS) * 1000);
    }
    res.locals.account = account;
    next();
  };
}

function verify(key: AccountKey, message: Buffer, sig: Buffer): boolean {
  try {
    const pub = key.type === "ED25519" ? PublicKey.fromStringED25519(key.key) : PublicKey.fromStringECDSA(key.key);
    return pub.verify(message, sig);
  } catch {
    return false;
  }
}
