// The Gateway's public books (ADR-0015): Receipts from HCS joined to the Gateway account's
// transactions on the mirror node. Only what the mirror node confirms is counted.
import type { HederaAccountId, MirrorNode, MirrorTx } from "./adapters/types.js";
import { hashscan } from "./hashscan.js";

/** Settlement happens before its Receipt; look this far back for it (seconds). */
const SETTLEMENT_LEAD_S = 600;
const AMOUNT = /^\d+$/;

interface Sent {
  amount: string;
  to?: string;
  txId?: string;
}
interface Receipt {
  quoteId: string;
  owner: string;
  account: HederaAccountId;
  price: string;
  charged: string;
  qualifying?: boolean;
  settlementTx: string;
  refund?: Sent | null;
  payout?: Sent | null;
  at: string;
}

type Link = { txId: string; hashscanUrl: string };
export interface LedgerRow {
  at: string;
  quoteId: string;
  owner: string;
  account: HederaAccountId;
  qualifying: boolean;
  /** The settlement is on the mirror node, SUCCESS, paid by this payer, crediting the Gateway the quoted price. */
  verified: boolean;
  price: string;
  charged: string;
  settlement: Link;
  refund: (Link & { amount: string }) | null;
  payout: (Link & { amount: string; to: string }) | null;
  receipt: Link & { sequence: number };
}

export interface Ledger {
  gatewayAccount: HederaAccountId;
  topicId: string;
  totals: { qualifyingRevenue: string; nonQualifyingRevenue: string; refunds: string; payouts: string; networkFees: string };
  rows: LedgerRow[];
}

const link = (txId: string): Link => ({ txId, hashscanUrl: hashscan(txId) });

export async function buildLedger(o: {
  mirror: MirrorNode;
  topicId: string;
  gateway: HederaAccountId;
  isQualifying: (payer: HederaAccountId) => Promise<boolean>;
  now: () => number;
  limit?: number;
}): Promise<Ledger> {
  const messages = await o.mirror.topicMessages(o.topicId, o.limit ?? 100);
  const receipts = messages.flatMap((m) => {
    const r = parse(m.message);
    return r ? [{ r, m }] : [];
  });
  const oldest = messages.at(-1)?.consensusAt;
  const since = String((oldest ? Math.floor(Number(oldest)) : Math.floor(o.now() / 1000)) - SETTLEMENT_LEAD_S);
  const txs = new Map((await o.mirror.accountTransactions(o.gateway, since)).map((t) => [t.txId, t]));
  const payers = [...new Set(receipts.map(({ r }) => r.account))];
  const clean = new Map(await Promise.all(payers.map(async (p) => [p, await o.isQualifying(p)] as const)));

  /** A Refund or payout the Gateway really sent: SUCCESS, and it cost the Gateway exactly amount + fee. */
  const sent = (x: Sent | null | undefined) => {
    const t = x?.txId ? txs.get(x.txId) : undefined;
    return t?.result === "SUCCESS" && t.credit === -(BigInt(x!.amount) + t.fee) ? { amount: x!.amount, ...link(t.txId) } : null;
  };

  const totals = { qualifyingRevenue: 0n, nonQualifyingRevenue: 0n, refunds: 0n, payouts: 0n, networkFees: 0n };
  const counted = new Set<string>(); // a settlement counts once (for its first Receipt), however many name it
  const rows: LedgerRow[] = [];
  for (const { r, m } of [...receipts].reverse()) {
    const s = txs.get(r.settlementTx);
    const verified = !counted.has(r.settlementTx) && s?.result === "SUCCESS" && s.credit === BigInt(r.price) && s.debited.includes(r.account);
    // The Receipt's flag and a fresh check must both say so: a builder never shows as qualifying.
    const qualifying = r.qualifying === true && clean.get(r.account) === true;
    const refund = sent(r.refund);
    const payoutSent = sent(r.payout);
    const payout = payoutSent && r.payout?.to ? { ...payoutSent, to: r.payout.to } : null;
    if (verified) {
      counted.add(r.settlementTx);
      // Revenue is what the Gateway kept: the price received less the Refund it really sent.
      totals[qualifying ? "qualifyingRevenue" : "nonQualifyingRevenue"] += BigInt(r.price) - BigInt(refund?.amount ?? 0);
      if (refund) totals.refunds += BigInt(refund.amount);
      if (payout) totals.payouts += BigInt(payout.amount);
    }
    rows.unshift({ at: r.at, quoteId: r.quoteId, owner: r.owner, account: r.account, qualifying, verified, price: r.price, charged: r.charged, settlement: link(r.settlementTx), refund, payout, receipt: { sequence: m.sequence, ...link(m.txId) } });
  }
  // Network fees: every transaction the Gateway account paid for (Receipts, rejections, Refunds, payouts).
  totals.networkFees = [...txs.values()].filter((t: MirrorTx) => t.payer === o.gateway && t.result === "SUCCESS").reduce((n, t) => n + t.fee, 0n);

  const str = (t: typeof totals) => ({ qualifyingRevenue: String(t.qualifyingRevenue), nonQualifyingRevenue: String(t.nonQualifyingRevenue), refunds: String(t.refunds), payouts: String(t.payouts), networkFees: String(t.networkFees) });
  return { gatewayAccount: o.gateway, topicId: o.topicId, totals: str(totals), rows };
}

const isStr = (x: unknown): x is string => typeof x === "string";
const isSent = (x: unknown) => x == null || (typeof x === "object" && AMOUNT.test(String((x as Sent).amount)) && ((x as Sent).txId === undefined || isStr((x as Sent).txId)));

/** A well-formed Receipt from a topic message; anything else (rejections, junk) is null. */
function parse(message: string): Receipt | null {
  let r: Record<string, unknown>;
  try {
    r = JSON.parse(message);
  } catch {
    return null;
  }
  const ok =
    r?.type === "receipt" &&
    [r.quoteId, r.owner, r.account, r.settlementTx, r.at].every(isStr) &&
    [r.price, r.charged].every((x) => isStr(x) && AMOUNT.test(x)) &&
    isSent(r.refund) &&
    isSent(r.payout);
  return ok ? (r as unknown as Receipt) : null;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const hbar = (tinybars: string) => `${(Number(tinybars) / 1e8).toFixed(8).replace(/\.?0+$/, "")} ℏ`;
const a = (l: Link | null, text: string) => (l ? `<a href="${esc(l.hashscanUrl)}">${esc(text)}</a>` : "—");

/** The public ledger page: plain HTML, rendered on the server. */
export function ledgerPage(l: Ledger): string {
  const t = l.totals;
  const rows = l.rows
    .map(
      (r) => `<tr><td>${esc(r.at)}</td><td>${esc(r.owner)}</td><td>${esc(r.account)}</td><td>${r.qualifying ? "qualifying" : "not qualifying"}</td>` +
        `<td>${r.verified ? a(r.settlement, hbar(r.charged)) : `${a(r.settlement, "unverified")}`}</td><td>${r.refund ? a(r.refund, hbar(r.refund.amount)) : "—"}</td>` +
        `<td>${r.payout ? a(r.payout, hbar(r.payout.amount)) : "—"}</td><td>${a(r.receipt, `#${r.receipt.sequence}`)}</td></tr>`,
    )
    .join("\n");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Context402 ledger</title>
<style>
body{font:15px/1.5 system-ui,sans-serif;margin:0 auto;max-width:72rem;padding:1.5rem 1rem;color:#1a1a1a;background:#fff}
@media (prefers-color-scheme:dark){body{color:#e8e8e8;background:#111}a{color:#8ab4f8}}
table{border-collapse:collapse;width:100%;font-size:14px}th,td{text-align:left;padding:.35rem .5rem;border-bottom:1px solid #8884}
dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(11rem,1fr));gap:.75rem}dt{font-size:13px;opacity:.7}dd{margin:0;font-size:1.25rem}
.scroll{overflow-x:auto}
</style></head><body>
<h1>Context402 ledger</h1>
<p>Hedera testnet. Gateway account ${esc(l.gatewayAccount)}; Receipts on HCS topic ${esc(l.topicId)}. Every amount links to its transaction on HashScan; revenue counts only settlements the mirror node confirms.</p>
<dl>
<div><dt>Qualifying revenue</dt><dd>${hbar(t.qualifyingRevenue)}</dd></div>
<div><dt>Non-qualifying revenue</dt><dd>${hbar(t.nonQualifyingRevenue)}</dd></div>
<div><dt>Refunds</dt><dd>${hbar(t.refunds)}</dd></div>
<div><dt>Owner payouts</dt><dd>${hbar(t.payouts)}</dd></div>
<div><dt>Network fees</dt><dd>${hbar(t.networkFees)}</dd></div>
</dl>
<div class="scroll"><table>
<thead><tr><th>When</th><th>Owner</th><th>Payer</th><th>Revenue</th><th>Charged</th><th>Refund</th><th>Owner payout</th><th>Receipt</th></tr></thead>
<tbody>
${rows || '<tr><td colspan="8">No paid queries yet.</td></tr>'}
</tbody></table></div>
</body></html>`;
}
