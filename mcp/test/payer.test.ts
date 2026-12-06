import { encodePaymentRequiredHeader } from "@x402/core/http";
import type { PaymentPayload } from "@x402/core/types";
import { PrivateKey } from "@hashgraph/sdk";
import { describe, expect, it } from "vitest";
import { x402HederaPayer, type PaymentResponse } from "../src/payer.js";

const key = PrivateKey.generateED25519();
const account = "0.0.5005";

const accept = {
  scheme: "exact",
  network: "hedera:testnet" as const,
  asset: "0.0.0",
  amount: "20000000",
  payTo: "0.0.999",
  maxTimeoutSeconds: 120,
  extra: { quoteId: "q9" },
};

const required = {
  x402Version: 2 as const,
  resource: { url: "/v1/query", description: "Context402 query" },
  accepts: [accept],
};

/** The 402 as the payer sees it: the requirements live in the `PAYMENT-REQUIRED` header (v2). */
const response = (): PaymentResponse => ({
  status: 402,
  headers: new Headers({ "PAYMENT-REQUIRED": encodePaymentRequiredHeader(required) }),
  body: null,
});

const payload = (over: Partial<PaymentPayload["accepted"]>): PaymentPayload => ({
  x402Version: 2,
  accepted: { ...accept, ...over },
  payload: { from: account, signature: "0xstub" },
});

function payer(createPaymentPayload: (req: unknown) => Promise<PaymentPayload>, maxQuoteTinybars = 100_000_000n) {
  return x402HederaPayer({ account, privateKeyDer: key.toStringDer(), maxQuoteTinybars, createPaymentPayload });
}

describe("x402HederaPayer", () => {
  it("reads the quote's amount and quote id", () => {
    const quote = payer(async () => payload({})).quote(response());
    expect(quote).toEqual({ amountTinybars: 20_000_000n, quoteId: "q9" });
  });

  it("checks the signed amount on the built payload, not accepts[0]", async () => {
    // accepts[0] says 0.2 ℏ; the payload the client actually built asks for 2 ℏ.
    const refuse = payer(async () => payload({ amount: "200000000" }));
    await expect(refuse.payment(response())).rejects.toThrow(/MAX_QUOTE_HBAR/);
  });

  it("refuses a payload that is not native HBAR on hedera:testnet", async () => {
    await expect(payer(async () => payload({ asset: "0.0.720" })).payment(response())).rejects.toThrow(/0\.0\.0/);
    await expect(payer(async () => payload({ network: "hedera:mainnet" })).payment(response())).rejects.toThrow(/hedera:testnet/);
  });

  it("signs a payload within the ceiling", async () => {
    const headers = await payer(async () => payload({ amount: "20000000" })).payment(response());
    expect(typeof headers["PAYMENT-SIGNATURE"]).toBe("string");
    expect(headers["PAYMENT-SIGNATURE"]!.length).toBeGreaterThan(0);
  });
});
