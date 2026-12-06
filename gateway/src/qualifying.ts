import type { HederaAccountId, MirrorNode } from "./adapters/types.js";

/**
 * Qualifying Revenue check (GLOSSARY): a payer is non-qualifying if it is a builder account or ever
 * received HBAR from one. The Gateway account is never counted as a builder here: its outgoing
 * transfers are Refunds and Owner payouts, which would otherwise taint every payer (ADR-0013).
 * "Funded" is permanent and cached for good; "clean" is re-checked after `ttlMs`.
 */
export function qualifyingCheck(mirror: MirrorNode, builderAccounts: HederaAccountId[], gatewayAccount: HederaAccountId | null, now: () => number, ttlMs = 60_000) {
  const builders = new Set(builderAccounts);
  const funders: ReadonlySet<HederaAccountId> = new Set(builderAccounts.filter((a) => a !== gatewayAccount));
  const clean = new Map<HederaAccountId, number>();
  const funded = new Set<HederaAccountId>();
  return async (payer: HederaAccountId): Promise<boolean> => {
    if (builders.has(payer) || funded.has(payer)) return false;
    if (funders.size === 0 || now() - (clean.get(payer) ?? -Infinity) < ttlMs) return true;
    try {
      if (await mirror.receivedHbarFrom(payer, funders)) {
        funded.add(payer);
        return false;
      }
      clean.set(payer, now());
      return true;
    } catch (err) {
      console.error(`Qualifying check for ${payer} failed; counting it as non-qualifying:`, err);
      return false;
    }
  };
}
