// Real MirrorNode: Hedera mirror node REST API, with a short key cache.
import type { AccountKey, HederaAccountId, MirrorNode, MirrorTx, TopicMessage } from "./types.js";

/** Keys cached at most; the oldest is dropped. */
const MAX_ACCOUNTS = 10_000;
/** Credit history read at most (pages of 100) before giving up on proving an account wasn't funded. */
const MAX_PAGES = 10;
/** Pages of account history the ledger reads at most. */
const MAX_LEDGER_PAGES = 20;

interface RawTx {
  transaction_id: string;
  name: string;
  result: string;
  consensus_timestamp: string;
  charged_tx_fee: number;
  transfers?: { account: string; amount: number }[];
}
interface RawMessage {
  sequence_number: number;
  consensus_timestamp: string;
  message: string; // base64
  chunk_info?: { initial_transaction_id: { account_id: string; transaction_valid_start: string }; number: number; total: number } | null;
}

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

  async topicMessages(topicId: string, limit: number): Promise<TopicMessage[]> {
    const raw: RawMessage[] = [];
    let url: string | null = `${this.baseUrl}/topics/${encodeURIComponent(topicId)}/messages?order=desc&limit=100`;
    // A chunked message's parts are consecutive; read a little past `limit` so the oldest one is whole.
    while (url && raw.length < limit + 20) {
      const body = (await this.get(url)) as { messages: RawMessage[]; links?: { next?: string | null } };
      raw.push(...body.messages);
      url = body.links?.next ? new URL(body.links.next, this.baseUrl).href : null;
    }
    // Reassemble chunked messages by their first transaction; keep those with every part.
    const groups = new Map<string, RawMessage[]>();
    for (const m of raw) {
      const id = m.chunk_info ? txIdOf(m.chunk_info.initial_transaction_id) : `seq-${m.sequence_number}`;
      const group = groups.get(id) ?? [];
      group.push(m);
      groups.set(id, group);
    }
    const out: TopicMessage[] = [];
    for (const [id, parts] of groups) {
      const total = parts[0].chunk_info?.total ?? 1;
      if (parts.length !== total) continue;
      parts.sort((a, b) => a.sequence_number - b.sequence_number);
      const last = parts.at(-1)!;
      out.push({
        sequence: last.sequence_number,
        consensusAt: last.consensus_timestamp,
        txId: id.startsWith("seq-") ? "" : id,
        message: Buffer.concat(parts.map((p) => Buffer.from(p.message, "base64"))).toString("utf8"),
      });
    }
    return out.sort((a, b) => b.sequence - a.sequence).slice(0, limit);
  }

  async accountTransactions(account: HederaAccountId, since: string): Promise<MirrorTx[]> {
    const out: MirrorTx[] = [];
    let url: string | null = `${this.baseUrl}/transactions?account.id=${encodeURIComponent(account)}&timestamp=gte:${encodeURIComponent(since)}&order=desc&limit=100`;
    for (let page = 0; url && page < MAX_LEDGER_PAGES; page++) {
      const body = (await this.get(url)) as { transactions: RawTx[]; links?: { next?: string | null } };
      for (const t of body.transactions) {
        out.push({
          txId: t.transaction_id,
          name: t.name,
          result: t.result,
          consensusAt: t.consensus_timestamp,
          payer: t.transaction_id.split("-")[0],
          fee: BigInt(t.charged_tx_fee),
          credit: (t.transfers ?? []).filter((x) => x.account === account).reduce((n, x) => n + BigInt(x.amount), 0n),
          debited: [...new Set((t.transfers ?? []).filter((x) => x.amount < 0).map((x) => x.account))],
        });
      }
      url = body.links?.next ? new URL(body.links.next, this.baseUrl).href : null;
    }
    return out;
  }

  private async get(url: string): Promise<unknown> {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`mirror node ${res.status}`);
    return res.json();
  }
}

/** Mirror form of a transaction id given as `{account_id, transaction_valid_start: "sec.nanos"}`. */
const txIdOf = (t: { account_id: string; transaction_valid_start: string }) => {
  const [sec, nanos = ""] = t.transaction_valid_start.split(".");
  return `${t.account_id}-${sec}-${nanos.padEnd(9, "0")}`;
};
