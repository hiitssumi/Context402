import { x402Client, x402HTTPClient } from "@x402/core/client";
import type { PaymentPayload, PaymentRequired } from "@x402/core/types";
import { createClientHederaSigner } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import { PrivateKey } from "@hiero-ledger/sdk";

/** A Gateway response, as the payer sees it. */
export interface PaymentResponse {
  status: number;
  headers: Headers;
  body: unknown;
}

/** The Capped Quote a 402 asks for. */
export interface Quote {
  amountTinybars: bigint;
  /** `extra.quoteId` of the accepted requirements (absent if the Gateway does not set one). */
  quoteId?: string;
}

/** Pays a 402 from the Budget Wallet. Injected so tests never touch x402 or the network. */
export interface Payer {
  quote(response: PaymentResponse): Quote;
  /** `PAYMENT-SIGNATURE` (v2) headers to retry the identical signed request with. */
  payment(response: PaymentResponse): Promise<Record<string, string>>;
}

export interface PayerOptions {
  account: string;
  privateKeyDer: string;
  /** Hard ceiling on the signed amount (tinybars); also handed to the x402 client. */
  maxQuoteTinybars: bigint;
  /** Test seam: build the payment payload without the scheme (defaults to the x402 client). */
  createPaymentPayload?: (required: PaymentRequired) => Promise<PaymentPayload>;
}

const NATIVE_HBAR = "0.0.0";
const HEDERA_TESTNET = "hedera:testnet";

/**
 * A real x402 client that pays from the Member's Budget Wallet on hedera:testnet. It mirrors
 * `gateway/scripts/smoke-testnet.ts`: the same `x402HTTPClient` + `ExactHederaScheme` shape.
 *
 * Two Hedera SDKs are used on purpose: `@hiero-ledger/sdk` here because `@x402/hedera`'s signer
 * takes that SDK's `PrivateKey`, and `@hashgraph/sdk` in `signer.ts` for the ADR-0010 request
 * signature (the Gateway verifies with the same library). The keys are interchangeable DER.
 */
export function x402HederaPayer(options: PayerOptions): Payer {
  const client = new x402HTTPClient(
    new x402Client()
      .setSpendControls({
        // Atomic (tinybar) per-payment cap, so the client itself refuses an oversized quote.
        allowedAssets: [{ network: HEDERA_TESTNET, asset: NATIVE_HBAR, maxAmountPerPayment: options.maxQuoteTinybars.toString() }],
      })
      .register("hedera:*", new ExactHederaScheme(createClientHederaSigner(options.account, PrivateKey.fromStringDer(options.privateKeyDer)))),
  );
  const required = (response: PaymentResponse) => client.getPaymentRequiredResponse((name) => response.headers.get(name), response.body);
  const createPaymentPayload = options.createPaymentPayload ?? ((requirements: PaymentRequired) => client.createPaymentPayload(requirements));
  return {
    quote(response) {
      const accepted = required(response).accepts[0];
      if (!accepted) throw new Error("Gateway returned a 402 without payment requirements");
      return { amountTinybars: BigInt(accepted.amount), quoteId: quoteIdOf(accepted) };
    },
    async payment(response) {
      // Build first, then check what was actually signed: `accepts[0]` alone can be misleading.
      const payload = await createPaymentPayload(required(response));
      refuseUnsafePayment(payload, options.maxQuoteTinybars);
      return client.encodePaymentSignatureHeader(payload);
    },
  };
}

/** Refuses a payload that is not native HBAR on hedera:testnet or whose signed amount exceeds the ceiling. */
export function refuseUnsafePayment(payload: PaymentPayload, maxQuoteTinybars: bigint): void {
  const { amount, asset, network } = payload.accepted;
  if (asset !== NATIVE_HBAR || network !== HEDERA_TESTNET) {
    throw new Error(`Refusing to pay ${asset} on ${network}: only native HBAR (${NATIVE_HBAR}) on ${HEDERA_TESTNET} is allowed.`);
  }
  let amountTinybars: bigint;
  try {
    amountTinybars = BigInt(amount);
  } catch {
    throw new Error(`Refusing to pay a non-tinybar amount ${JSON.stringify(amount)}.`);
  }
  if (amountTinybars > maxQuoteTinybars) {
    throw new Error(`Capped Quote of ${amountTinybars} tinybars exceeds MAX_QUOTE_HBAR (${maxQuoteTinybars} tinybars); refusing to pay.`);
  }
}

function quoteIdOf(accepted: { extra?: unknown }): string | undefined {
  const extra = accepted.extra as { quoteId?: unknown } | undefined;
  return typeof extra?.quoteId === "string" ? extra.quoteId : undefined;
}
