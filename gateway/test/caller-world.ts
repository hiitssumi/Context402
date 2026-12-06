// Shared setup for paid caller routes: a demo Owner with employee + intern on its ENS Roster.
import { PrivateKey } from "@hashgraph/sdk";
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";
import request from "supertest";
import { expect } from "vitest";
import { createApp } from "../src/app.js";
import { fakeDeps } from "../src/adapters/fakes.js";
import { canonicalRequest } from "../src/signing.js";

export const OWNER = "demo.context402.eth";
export const T0 = 1_765_000_000;

export interface Account {
  id: string;
  key: PrivateKey;
}
export const employee: Account = { id: "0.0.2001", key: PrivateKey.generateED25519() };
export const intern: Account = { id: "0.0.2002", key: PrivateKey.generateECDSA() };
/** Not on the Roster: an Outside Agent. */
export const outsider: Account = { id: "0.0.3003", key: PrivateKey.generateED25519() };
export const PAYOUT = "0.0.7000";
export const BUILDER = "0.0.8000";
export const GATEWAY = "0.0.5000";

/**
 * A fresh Gateway on fakes: Handbook (employee + intern), Board deck (nobody) and Pricing (Published)
 * Slices; the Owner's payout account; builder account BUILDER.
 */
export async function callerWorld() {
  const deps = fakeDeps();
  const w = { deps, clock: T0 * 1000, app: undefined as unknown as ReturnType<typeof createApp> };
  w.app = createApp(deps, { now: () => w.clock, builderAccounts: [BUILDER, GATEWAY], gatewayAccount: GATEWAY, topicId: "0.0.9000" });
  for (const a of [employee, intern, outsider]) {
    deps.mirrorNode.keys.set(a.id, { type: a.key.type === "ED25519" ? "ED25519" : "ECDSA_SECP256K1", key: a.key.publicKey.toStringRaw() });
  }
  deps.ens.set(OWNER, "context402-roles", JSON.stringify({ employee: { tags: ["handbook", "ops"] }, intern: { tags: ["handbook"] } }));
  deps.ens.set(OWNER, "context402-members", "employee,intern");
  deps.ens.set(OWNER, "context402-payout", PAYOUT);
  for (const [label, a] of [["employee", employee], ["intern", intern]] as const) {
    deps.ens.set(`${label}.${OWNER}`, "hedera-account", a.id);
    deps.ens.set(`${label}.${OWNER}`, "context402-role", label);
  }
  const { slice: handbook } = await deps.chunkService.createSlice({
    owner: OWNER, title: "Handbook", tags: ["handbook"], visibility: "private", text: "# Leave\nTwenty days of paid leave a year.",
    source: "paste", sourceUrl: null, sourceUpdatedAt: "2026-11-01T00:00:00Z", demo: true,
  });
  const { slice: board } = await deps.chunkService.createSlice({
    owner: OWNER, title: "Board deck", tags: ["board"], visibility: "private", text: "# Q4\nLeave the numbers alone.",
    source: "paste", sourceUrl: null, sourceUpdatedAt: null, demo: true,
  });
  const { slice: pricing } = await deps.chunkService.createSlice({
    owner: OWNER, title: "Pricing", tags: ["pricing"], visibility: "published", text: "# Pricing\nOne query costs a cent.",
    source: "paste", sourceUrl: null, sourceUpdatedAt: null, demo: true,
  });

  /** A signed POST at the current clock, optionally carrying an x402 payment (or a raw PAYMENT-SIGNATURE). */
  function call(who: Account, path: string, body: unknown, payment?: PaymentPayload | string) {
    const raw = JSON.stringify(body);
    const ts = Math.floor(w.clock / 1000);
    const sig = Buffer.from(who.key.sign(Buffer.from(canonicalRequest("POST", path, raw, ts)))).toString("hex");
    const req = request(w.app).post(path).set({ "x-c402-account": who.id, "x-c402-ts": String(ts), "x-c402-sig": sig, "content-type": "application/json" });
    if (payment) req.set("PAYMENT-SIGNATURE", typeof payment === "string" ? payment : encodePaymentSignatureHeader(payment));
    return req.send(raw);
  }

  /** The 402 for this request and its quoted requirements. */
  async function quote(who: Account, path: string, body: unknown) {
    const res = await call(who, path, body);
    expect(res.status).toBe(402);
    const required = decodePaymentRequiredHeader(res.headers["payment-required"]);
    return { res, required, accepted: required.accepts[0] };
  }

  /** Quote, then pay it from `who`'s account. */
  async function quoteAndPay(who: Account, path: string, body: unknown) {
    const { accepted } = await quote(who, path, body);
    deps.facilitator.payer = who.id;
    return { accepted, res: await call(who, path, body, pay(accepted)) };
  }

  return { ...w, get clock() { return w.clock; }, set clock(v: number) { w.clock = v; }, handbook, board, pricing, call, quote, quoteAndPay };
}

export const pay = (accepted: PaymentRequirements): PaymentPayload => ({ x402Version: 2, accepted, payload: { transaction: "base64-signed-transfer" } });
