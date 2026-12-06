import { x402Client, x402HTTPClient } from "@x402/core/client";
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
  payTo: string;
}

/** Pays a 402 from the Budget Wallet. Injected so tests never touch x402 or the network. */
export interface Payer {
  quote(response: PaymentResponse): Quote;
  /** `PAYMENT-SIGNATURE` (v2) headers to retry the identical signed request with. */
  payment(response: PaymentResponse): Promise<Record<string, string>>;
}

/**
 * A real x402 client that pays from the Member's Budget Wallet on hedera:testnet.
 * The spend control is the wallet's balance; the per-query ceiling is enforced by the tool.
 */
export function x402HederaPayer(account: string, privateKeyDer: string): Payer {
  const client = new x402HTTPClient(
    new x402Client()
      .setSpendControls({ allowedAssets: [{ network: "hedera:testnet", asset: "0.0.0" }] })
      .register("hedera:*", new ExactHederaScheme(createClientHederaSigner(account, PrivateKey.fromStringDer(privateKeyDer)))),
  );
  const required = (response: PaymentResponse) => client.getPaymentRequiredResponse((name) => response.headers.get(name), response.body);
  return {
    quote(response) {
      const accepted = required(response).accepts[0];
      if (!accepted) throw new Error("Gateway returned a 402 without payment requirements");
      return { amountTinybars: BigInt(accepted.amount), payTo: accepted.payTo };
    },
    async payment(response) {
      return client.encodePaymentSignatureHeader(await client.createPaymentPayload(required(response)));
    },
  };
}
