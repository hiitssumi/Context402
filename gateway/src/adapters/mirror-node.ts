// Real MirrorNode: Hedera mirror node REST API, with a short key cache.
import type { AccountKey, HederaAccountId, MirrorNode } from "./types.js";

/** Keys cached at most; the oldest is dropped. */
const MAX_ACCOUNTS = 10_000;
/** Credit history read at most (pages of 100) before giving up on proving an account wasn't funded. */
const MAX_PAGES = 10;

export class HttpMirrorNode implements MirrorNode {
  private cache = new Map<HederaAccountId, { at: number; key: AccountKey | null }>();

  constructor(
    private baseUrl: string, // e.g. https://testnet.mirrornode.hedera.com/api/v1
    private now: () => number = Date.now,
    private ttlMs = 60_000,
  ) {}

  async getAccountKey(account: HederaAccountId): Promise<AccountKey | null> {
    const hit = this.cache.get(account);
    if (hit && this.now() - hit.at < this.ttlMs) return hit.key;
    const res = await fetch(`${this.baseUrl}/accounts/${encodeURIComponent(account)}`, { signal: AbortSignal.timeout(10_000) });
    if (res.status === 404) return null; // unknown accounts aren't cached: they may be created any moment
    if (!res.ok) throw new Error(`mirror node ${res.status}`);
    const body = (await res.json()) as { key?: { _type?: string; key?: string } | null };
    const { _type, key } = body.key ?? {};
    // Key lists / threshold keys can't sign one request; treat as unverifiable.
    const out: AccountKey | null = (_type === "ED25519" || _type === "ECDSA_SECP256K1") && key ? { type: _type, key } : null;
    this.cache.delete(account); // re-insert at the end: oldest first
    this.cache.set(account, { at: this.now(), key: out });
    if (this.cache.size > MAX_ACCOUNTS) this.cache.delete(this.cache.keys().next().value!);
    return out;
  }

  /** Scans the account's incoming transfers (newest first). Past MAX_PAGES it answers true: unproven = not clean. */
  async receivedHbarFrom(account: HederaAccountId, senders: ReadonlySet<HederaAccountId>): Promise<boolean> {
    let url: string | null = `${this.baseUrl}/transactions?account.id=${encodeURIComponent(account)}&type=credit&order=desc&limit=100`;
    for (let page = 0; url && page < MAX_PAGES; page++) {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`mirror node ${res.status}`);
      const body = (await res.json()) as { transactions: { transfers?: { account: string; amount: number }[] }[]; links?: { next?: string | null } };
      if (body.transactions.some((t) => t.transfers?.some((x) => x.amount < 0 && senders.has(x.account)))) return true;
      url = body.links?.next ? new URL(body.links.next, this.baseUrl).href : null; // next is an absolute path
    }
    return url !== null;
  }
}
