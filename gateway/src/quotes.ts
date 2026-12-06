import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";
import type { HederaAccountId, Tinybars } from "./adapters/types.js";

/** Price of one Chunk fetch Step: 0.01 ℏ. */
export const CHUNK_FETCH_PRICE: Tinybars = 1_000_000n;
/** How long a Capped Quote can be paid. */
export const QUOTE_TTL_MS = 120_000;
/** Open quotes kept at most (oldest dropped): every unpaid 402 adds one. */
const MAX_OPEN = 10_000;

/** A Capped Quote: the x402 requirements for one request by one account (ADR-0011). */
export interface Quote {
  id: string;
  account: HederaAccountId;
  /** sha256 of the request body it priced: the paid retry must be the same request. */
  bodyHash: string;
  amount: Tinybars;
  requirements: PaymentRequirements;
  expiresAt: number;
}

/** Open Capped Quotes, in Gateway memory: each is paid at most once, then dropped. */
export function quoteBook(now: () => number) {
  const open = new Map<string, Quote>();
  return {
    newId: () => randomUUID(),
    add(quote: Omit<Quote, "expiresAt">): Quote {
      // Insertion order is expiry order: drop the ones that can no longer be paid.
      for (const [id, q] of open) {
        if (q.expiresAt > now()) break;
        open.delete(id);
      }
      const q = { ...quote, expiresAt: now() + QUOTE_TTL_MS };
      open.set(q.id, q);
      if (open.size > MAX_OPEN) open.delete(open.keys().next().value!);
      return q;
    },
    /**
     * Takes the quote this payment answers, if it may be paid by `account` for the request hashed
     * `bodyHash`; otherwise says why. Synchronous, so two concurrent payments can't both take it.
     */
    take(payment: PaymentPayload, account: HederaAccountId, bodyHash: string): Quote | string {
      const q = open.get(String(payment.accepted?.extra?.quoteId ?? ""));
      if (!q) return "unknown or already used quote";
      if (q.expiresAt <= now()) return "quote expired";
      if (q.account !== account) return "quote belongs to another account";
      if (q.bodyHash !== bodyHash) return "quote was for a different request";
      if (!isDeepStrictEqual(payment.accepted, q.requirements)) return "payment does not match the quote";
      open.delete(q.id);
      return q;
    },
  };
}
