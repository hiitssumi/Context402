import { PrivateKey } from "@hashgraph/sdk";
import { canonicalRequest } from "./canonical.js";

/** Signs Gateway requests with the Budget Wallet's Hedera key (ADR-0010). The key stays in process. */
export interface RequestSigner {
  account: string;
  /** `x-c402-account`, `x-c402-ts` and `x-c402-sig` for one request. */
  signedHeaders(method: string, path: string, rawBody: string): Record<string, string>;
}

export function hederaRequestSigner(account: string, privateKeyDer: string, now: () => number): RequestSigner {
  const key = PrivateKey.fromStringDer(privateKeyDer);
  return {
    account,
    signedHeaders(method, path, rawBody) {
      const ts = Math.floor(now() / 1000);
      const signature = Buffer.from(key.sign(Buffer.from(canonicalRequest(method, path, rawBody, ts)))).toString("hex");
      return { "x-c402-account": account, "x-c402-ts": String(ts), "x-c402-sig": signature };
    },
  };
}

/** The configured key's public key in the mirror node's raw hex form (for the startup account check). */
export function publicKeyRaw(privateKeyDer: string): string {
  return PrivateKey.fromStringDer(privateKeyDer).publicKey.toStringRaw();
}
