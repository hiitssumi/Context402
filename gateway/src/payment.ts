// x402 payment for priced caller requests (ADR-0011): 402 with a Capped Quote, or verify → work → settle.
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader } from "@x402/core/http";
import type { PaymentPayload } from "@x402/core/types";
import type { Response } from "express";
import type { Deps, HederaAccountId, Tinybars } from "./adapters/types.js";
import { UpstreamError } from "./errors.js";
import { quoteBook, type Quote } from "./quotes.js";
import { sha256hex, type RawBodyRequest } from "./signing.js";

/** What a request costs at most, and what it buys (shown in the 402). */
export interface Price {
  cap: Tinybars;
  resource: string;
  description: string;
}

const upstream =
  (name: string) =>
  (err: unknown): never => {
    throw new UpstreamError(name, err);
  };

/** Refunds smaller than this cost more in fees than they return (0.001 ℏ). */
const MIN_REFUND: Tinybars = 100_000n;

/** A Refund or Owner payout: sent (with its tx), skipped (with why), or failed. Never a fake success. */
export type Transfer = { amount: string; skipped: string } | { amount: string; to: HederaAccountId; txId: string } | { amount: string; to: HederaAccountId; failed: true };

export function x402Payments(deps: Pick<Deps, "facilitator" | "hedera">, now: () => number) {
  const quotes = quoteBook(now);

  /** 402 with a fresh Capped Quote for this request; `error` says why an attached payment wasn't taken. */
  async function quote402(res: Response, account: HederaAccountId, bodyHash: string, price: Price, error = "payment required") {
    const id = quotes.newId();
    const requirements = await deps.facilitator.requirements(price.cap, { quoteId: id }).catch(upstream("facilitator"));
    const quote = quotes.add({ id, account, bodyHash, amount: price.cap, requirements });
    const required = { x402Version: 2, error, resource: { url: price.resource, description: price.description }, accepts: [requirements] };
    res.status(402).set("PAYMENT-REQUIRED", encodePaymentRequiredHeader(required));
    res.json({ ...required, quote: { id, account, amount: String(price.cap), expiresAt: new Date(quote.expiresAt).toISOString() } });
  }

  /**
   * Runs `work` only for a request carrying a valid payment, from the signing account, of a live quote
   * for exactly this request; then settles. `work` runs before settling, so if it fails nothing is
   * charged. Answers the request itself (400/402) and returns null when it doesn't go ahead.
   */
  async function paid<T>(req: RawBodyRequest, res: Response, account: HederaAccountId, price: Price, work: (quote: Quote) => Promise<T>) {
    const bodyHash = sha256hex(req.rawBody ?? "");
    const header = req.get("payment-signature");
    if (!header) return void (await quote402(res, account, bodyHash, price));
    let payment: PaymentPayload;
    try {
      payment = decodePaymentSignatureHeader(header);
    } catch {
      return void res.status(400).json({ error: "malformed PAYMENT-SIGNATURE header" });
    }

    const quote = quotes.take(payment, account, bodyHash);
    if (typeof quote === "string") return void (await quote402(res, account, bodyHash, price, quote));
    const verified = await deps.facilitator.verify(payment, quote.requirements).catch(upstream("facilitator"));
    if (!verified.valid) return void (await quote402(res, account, bodyHash, price, `payment invalid: ${verified.reason ?? "unknown"}`));
    if (verified.payer !== account) return void (await quote402(res, account, bodyHash, price, "payment must come from the signing account"));

    const result = await work(quote);
    const settled = await deps.facilitator.settle(payment, quote.requirements).catch((err) => {
      // A timeout may still have settled: log enough to reconcile by hand.
      console.error(`settlement of quote ${quote.id} by ${account} (${quote.amount} tinybars) has an unknown outcome:`, err);
      throw new UpstreamError("facilitator", err);
    });
    if (!settled.success || !settled.txId) return void (await quote402(res, account, bodyHash, price, `settlement failed: ${settled.reason ?? "unknown"}`));
    res.set("PAYMENT-RESPONSE", encodePaymentResponseHeader({ success: true, transaction: settled.txId, network: quote.requirements.network, payer: account }));
    return { quote, settlementTx: settled.txId, result };
  }

  /** Sends HBAR from the Gateway account; a failure is logged (with what to check before resending) and returned. */
  async function send(to: HederaAccountId, amount: Tinybars, memo: string): Promise<Transfer> {
    try {
      const { txId } = await deps.hedera.transfer(to, amount, memo);
      return { amount: String(amount), to, txId };
    } catch (err) {
      console.error(`"${memo}" (${amount} tinybars to ${to}) failed; check the mirror node for that memo before resending:`, err);
      return { amount: String(amount), to, failed: true };
    }
  }

  /** Returns cap − charged to the payer on-chain, unless it is under 0.001 ℏ (ADR-0012). */
  function refund(quote: Quote, charged: Tinybars): Promise<Transfer> | Transfer {
    const amount = quote.amount - charged;
    if (amount < MIN_REFUND) return { amount: String(amount), skipped: "below 0.001 ℏ" };
    return send(quote.account, amount, `Context402 Refund ${quote.id}`);
  }

  /** Pays the Owner 50% of charged (ADR-0013), unless it has no payout account. */
  function payout(quote: Quote, to: HederaAccountId | null, charged: Tinybars): Promise<Transfer> | Transfer {
    if (!to) return { amount: String(charged / 2n), skipped: "Owner has no payout account" };
    return send(to, charged / 2n, `Context402 payout ${quote.id}`);
  }

  return { paid, refund, payout };
}
