// Real Facilitator: Blocky402 over x402 v2 (`exact` scheme, native HBAR on Hedera testnet), ADR-0011.
import { TransactionId } from "@hashgraph/sdk";
import { HTTPFacilitatorClient, x402ResourceServer } from "@x402/core/server";
import { SettleError, VerifyError, type PaymentPayload, type PaymentRequirements } from "@x402/core/types";
import { ExactHederaScheme } from "@x402/hedera/exact/server";
import { mirrorTxId } from "./hedera-writer.js";
import type { Facilitator, HederaAccountId, Tinybars } from "./types.js";

const NETWORK = "hedera:testnet";
const HBAR = "0.0.0";

export class Blocky402 implements Facilitator {
  private server: x402ResourceServer;
  private ready: Promise<void> | null = null;

  constructor(
    url: string, // e.g. https://api.testnet.blocky402.com
    private payTo: HederaAccountId, // the Gateway account
  ) {
    this.server = new x402ResourceServer(new HTTPFacilitatorClient({ url })).register(NETWORK, new ExactHederaScheme());
  }

  /** Fetches the facilitator's fee payer (GET /supported) once; retried after a failure. */
  private init() {
    this.ready ??= this.server.initialize().catch((err) => {
      this.ready = null;
      throw err;
    });
    return this.ready;
  }

  async requirements(amount: Tinybars, extra: Record<string, string>): Promise<PaymentRequirements> {
    await this.init();
    const [req] = await this.server.buildPaymentRequirements({
      scheme: "exact",
      network: NETWORK,
      payTo: this.payTo,
      price: { asset: HBAR, amount: String(amount) },
      maxTimeoutSeconds: 120,
      extra,
    });
    return req;
  }

  async verify(payment: PaymentPayload, requirements: PaymentRequirements) {
    try {
      const v = await this.server.verifyPayment(payment, requirements);
      return { valid: v.isValid, payer: v.payer, reason: v.invalidReason };
    } catch (err) {
      if (err instanceof VerifyError) return { valid: false, payer: err.payer, reason: err.invalidReason ?? err.message };
      throw err;
    }
  }

  async settle(payment: PaymentPayload, requirements: PaymentRequirements) {
    try {
      const s = await this.server.settlePayment(payment, requirements);
      if (!s.success) return { success: false, payer: s.payer, reason: s.errorReason };
      // The facilitator reports the SDK form `0.0.x@sec.nanos`; HashScan and the mirror node use `0.0.x-sec-nanos`.
      return { success: true, payer: s.payer, txId: mirrorTxId(TransactionId.fromString(s.transaction)) };
    } catch (err) {
      if (err instanceof SettleError) return { success: false, payer: err.payer, reason: err.errorReason ?? err.message };
      throw err;
    }
  }
}
