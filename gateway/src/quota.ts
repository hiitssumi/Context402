import type { HederaAccountId } from "./adapters/types.js";

const DAY_MS = 24 * 3600 * 1000;

/**
 * Paid queries per Member per Owner for the current UTC day (Query Quota, ADR-0014). Counted only
 * once a payment settles. In Gateway memory, like quotes: a restart forgets today's counts.
 */
export function quotaBook(now: () => number) {
  let day = -1;
  const used = new Map<string, number>();
  /** Today's counts; a new UTC day starts empty. */
  const today = () => {
    const d = Math.floor(now() / DAY_MS);
    if (d !== day) {
      day = d;
      used.clear();
    }
    return used;
  };
  const key = (owner: string, account: HederaAccountId) => `${owner}|${account}`;
  return {
    used: (owner: string, account: HederaAccountId) => today().get(key(owner, account)) ?? 0,
    count(owner: string, account: HederaAccountId) {
      const m = today();
      const k = key(owner, account);
      m.set(k, (m.get(k) ?? 0) + 1);
    },
  };
}
