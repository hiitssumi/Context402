import request from "supertest";
import type { PrivateKeyAccount } from "viem/accounts";
import type { createApp } from "../src/app.js";
import { canonicalRequest } from "../src/signing.js";

/** Sends a request signed by `signer` over the canonical request (ADR-0004). */
export async function signedRequest(
  app: ReturnType<typeof createApp>,
  method: "GET" | "POST" | "PUT" | "PATCH",
  path: string,
  body: unknown,
  signer: PrivateKeyAccount,
  ts: number,
) {
  const raw = body === undefined ? "" : JSON.stringify(body);
  const sig = await signer.signMessage({ message: canonicalRequest(method, path, raw, ts) });
  const req = request(app)
    [method.toLowerCase() as "get" | "post" | "put" | "patch"](path)
    .set("x-c402-address", signer.address)
    .set("x-c402-ts", String(ts))
    .set("x-c402-sig", sig);
  return body === undefined ? req : req.set("content-type", "application/json").send(raw);
}
