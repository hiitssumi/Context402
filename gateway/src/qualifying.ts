import type { HederaAccountId, MirrorNode } from "./adapters/types.js";

/** Payers remembered as builder-funded (oldest dropped). */
const MAX_FUNDED = 10_000;

/**
 * Qualifying Revenue check (GLOSSARY): a payer is non-qualifying if it is a builder account or ever
 * received HBAR from one. The Gateway account is never counted as a builder here: its outgoing
 * transfers are Refunds and Owner payouts, which would otherwise taint every payer (ADR-0013).
 * "Funded" is permanent, so it is remembered; "clean" is re-checked on every paid query.
 */
export function qualifyingCheck(mirror: MirrorNode, builderAccounts: HederaAccountId[], gatewayAccount: HederaAccountId | null) {
  const builders = new Set(builderAccounts);
  const funders: ReadonlySet<HederaAccountId> = new Set(builderAccounts.filter((a) => a !== gatewayAccount));
  const funded = new Set<HederaAccountId>();
  return async (payer: HederaAccountId): Promise<boolean> => {
    if (builders.has(payer) || funded.has(payer)) return false;
    if (funders.size === 0) return true;
    try {
      if (!(await mirror.receivedHbarFrom(payer, funders))) return true;
    } catch (err) {
      console.error(`Qualifying check for ${payer} failed; counting it as non-qualifying:`, err);
      return false;
    }
    funded.add(payer);
    if (funded.size > MAX_FUNDED) funded.delete(funded.values().next().value!);
    return false;
  };
}
