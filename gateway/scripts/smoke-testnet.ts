// Testnet smoke (#6, not in the fast suite): real ENS, real Gateway, real HBAR.
//   npm run smoke -- <owner ENS name>
// Resolves the Owner's `agent-endpoint[web]` in ENS (GATEWAY_URL overrides it for a local Gateway), then:
//   1. employee: signed Chunk query → 402 Capped Quote → pays over x402 → Chunks + Receipt, both checked on the mirror node
//   2. employee: orchestrated query → 402 → pays → answer + Steps + Refund + Receipt, checked on the mirror node
//   2b. employee: direct inference over its own conversation → answer + Refund + Receipt
//   3. intern: asks for a Slice its Role can't read → 403 + HCS rejection, never a 402
//   4. outsider (not on the Roster): pays for a Published Slice query → Owner payout of 50%, checked on the mirror node
// Env: SEPOLIA_RPC_URL, DEMO_EMPLOYEE_ACCOUNT/KEY, DEMO_INTERN_ACCOUNT/KEY (chain/.env.demo), optional GATEWAY_URL, MIRROR_NODE_URL.
import { PrivateKey as SigningKey } from "@hashgraph/sdk";
import { PrivateKey } from "@hiero-ledger/sdk";
import { x402Client, x402HTTPClient } from "@x402/core/client";
import { createClientHederaSigner } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { canonicalRequest } from "../src/signing.js";

const env = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`missing env ${k}`);
  return v;
};
const owner = normalize(process.argv[2] ?? env("SMOKE_OWNER"));
const MIRROR = process.env.MIRROR_NODE_URL ?? "https://testnet.mirrornode.hedera.com/api/v1";

interface Caller {
  name: string;
  account: string;
  key: string; // DER
}
const employee: Caller = { name: "employee", account: env("DEMO_EMPLOYEE_ACCOUNT"), key: env("DEMO_EMPLOYEE_KEY") };
const intern: Caller = { name: "intern", account: env("DEMO_INTERN_ACCOUNT"), key: env("DEMO_INTERN_KEY") };
const outsider: Caller = { name: "outsider", account: env("DEMO_OUTSIDER_ACCOUNT"), key: env("DEMO_OUTSIDER_KEY") };

function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Error(`FAIL: ${what}`);
  console.log(`  ✓ ${what}`);
}

// 0. Discover the Gateway from ENS.
const ens = createPublicClient({ chain: sepolia, transport: http(process.env.SEPOLIA_RPC_URL) });
const endpoint = await ens.getEnsText({ name: owner, key: "agent-endpoint[web]" });
const base = process.env.GATEWAY_URL ?? (endpoint ? new URL(endpoint).origin : null);
console.log(`${owner}: agent-endpoint[web] = ${endpoint}; using ${base}`);
if (!base) throw new Error("no endpoint in ENS and no GATEWAY_URL");

/** A request signed with the caller's Hedera key (ADR-0010), optionally with x402 headers. */
async function call(who: Caller, method: "GET" | "POST", path: string, body?: unknown, headers: Record<string, string> = {}) {
  const raw = body === undefined ? "" : JSON.stringify(body);
  const ts = Math.floor(Date.now() / 1000);
  const sig = Buffer.from(SigningKey.fromStringDer(who.key).sign(Buffer.from(canonicalRequest(method, path, raw, ts)))).toString("hex");
  return fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", "x-c402-account": who.account, "x-c402-ts": String(ts), "x-c402-sig": sig, ...headers },
    body: raw || undefined,
  });
}
const catalog = async (who: Caller) => (await (await call(who, "GET", `/v1/owners/${owner}/catalog`)).json()) as { role: string; slices: { id: string; title: string }[] };

/** Polls the mirror node until it has the transaction (it lags consensus by seconds, on bad days minutes). */
async function mirrorTx(txId: string) {
  for (let i = 0; i < 120; i++) {
    const res = await fetch(`${MIRROR}/transactions/${txId}`);
    if (res.ok) return ((await res.json()) as { transactions: { name: string; result: string }[] }).transactions[0];
    await new Promise((r) => setTimeout(r, 1500));
  }
  return null;
}

/** An x402 client paying from the caller's own account (its Budget Wallet). */
const x402For = (who: Caller) =>
  new x402HTTPClient(
    new x402Client()
      .setSpendControls({ allowedAssets: [{ network: "hedera:testnet", asset: "0.0.0" }] })
      .register("hedera:*", new ExactHederaScheme(createClientHederaSigner(who.account, PrivateKey.fromStringDer(who.key)))),
  );

/** Unpaid request → 402 → pays the Capped Quote from `who` → the paid response. */
async function payFor<T>(path: string, body: unknown, who: Caller = employee): Promise<T> {
  const client = x402For(who);
  const first = await call(who, "POST", path, body);
  check(first.status === 402, `${path} unpaid → 402 (got ${first.status})`);
  const required = client.getPaymentRequiredResponse((n) => first.headers.get(n), await first.json());
  const accepted = required.accepts[0];
  check(accepted.asset === "0.0.0" && accepted.maxTimeoutSeconds === 120, `Capped Quote ${accepted.amount} tinybars to ${accepted.payTo}, valid 120s`);
  const payment = await client.createPaymentPayload(required);
  const paid = await call(who, "POST", path, body, client.encodePaymentSignatureHeader(payment) as Record<string, string>);
  const result = (await paid.json()) as T & { error?: string };
  check(paid.status === 200, `${path} paid → 200 (got ${paid.status} ${result.error ?? ""})`);
  return result;
}

interface Paid {
  settlement: { txId: string; hashscanUrl: string };
  receipt: { topicId: string; sequence: number; txId: string; hashscanUrl: string } | null;
  payout: { amount: string; to?: string; txId?: string; hashscanUrl?: string; skipped?: string } | null;
}
async function checkOnLedger(result: Paid) {
  const settleTx = await mirrorTx(result.settlement.txId);
  check(settleTx?.name === "CRYPTOTRANSFER" && settleTx.result === "SUCCESS", `settlement on mirror node: ${result.settlement.hashscanUrl}`);
  check(result.receipt, "Receipt written");
  const receiptTx = await mirrorTx(result.receipt.txId);
  check(receiptTx?.name === "CONSENSUSSUBMITMESSAGE" && receiptTx.result === "SUCCESS", `Receipt on HCS: ${result.receipt.hashscanUrl}`);
}

// 1. Employee pays for a Chunk query.
console.log("employee: paid Chunk query");
const empCatalog = await catalog(employee);
check(empCatalog.role === "employee", `catalog role is employee (${empCatalog.slices.length} readable Slices)`);
const query = { owner, query: process.env.SMOKE_QUERY ?? "handbook", k: 3 };
const chunks = await payFor<Paid & { chunks: { citation: { title: string } }[] }>("/v1/chunks", query);
check(chunks.chunks.length > 0, `${chunks.chunks.length} Chunks, cited: ${[...new Set(chunks.chunks.map((c) => c.citation.title))].join(", ")}`);
await checkOnLedger(chunks);

// 2. Employee asks an orchestrated question: metered Steps, Refund of the unused cap.
console.log("employee: orchestrated query");
const asked = await payFor<Paid & { answer: string | null; partial: boolean; steps: { type: string }[]; charged: string; refund: { amount: string; txId?: string; hashscanUrl?: string; skipped?: string } | null }>(
  "/v1/query",
  { owner, question: process.env.SMOKE_QUESTION ?? "How many days of annual leave do employees get?", maxSteps: 4 },
);
check(asked.answer && !asked.partial, `answer: ${asked.answer}`);
check(asked.steps.length > 0, `Steps: ${asked.steps.map((s) => s.type).join(" → ")}; charged ${asked.charged} tinybars`);
check(asked.refund, `Refund ${asked.refund?.amount} tinybars ${asked.refund?.skipped ?? ""}`);
if (asked.refund.txId) {
  const refundTx = await mirrorTx(asked.refund.txId);
  check(refundTx?.name === "CRYPTOTRANSFER" && refundTx.result === "SUCCESS", `Refund on mirror node: ${asked.refund.hashscanUrl}`);
}
await checkOnLedger(asked);

// 2b. Employee buys inference directly over a conversation it brings.
console.log("employee: direct inference");
const conversed = await payFor<Paid & { answer: string | null; steps: { type: string }[]; charged: string; refund: { amount: string } | null }>("/v1/inference", {
  owner,
  messages: [
    { role: "user", content: "I want to plan time off." },
    { role: "assistant", content: "Happy to help. What would you like to know?" },
    { role: "user", content: process.env.SMOKE_QUESTION ?? "How many days of annual leave do employees get?" },
  ],
  maxSteps: 4,
});
check(conversed.answer, `answer: ${conversed.answer}`);
check(conversed.steps.length > 0, `Steps: ${conversed.steps.map((s) => s.type).join(" → ")}; charged ${conversed.charged}, Refund ${conversed.refund?.amount}`);
await checkOnLedger(conversed);

// 3. Intern asks for a Slice only the employee may read: 403 + HCS rejection, no 402.
console.log("intern: forbidden Slice");
const internIds = new Set((await catalog(intern)).slices.map((s) => s.id));
const forbidden = empCatalog.slices.find((s) => !internIds.has(s.id));
check(forbidden, `a Slice the intern can't read: ${forbidden?.title}`);
const denied = await call(intern, "POST", "/v1/chunks", { ...query, sliceIds: [forbidden.id] });
const rejection = (await denied.json()) as { rejection?: { txId: string; hashscanUrl: string } | null };
check(denied.status === 403 && !denied.headers.get("payment-required"), `→ 403 with no payment asked (got ${denied.status})`);
check(rejection.rejection, "rejection written");
const rejectTx = await mirrorTx(rejection.rejection.txId);
check(rejectTx?.result === "SUCCESS", `rejection on HCS: ${rejection.rejection.hashscanUrl}`);

// 4. An Outside Agent buys Chunks of a Published Slice: the Owner is paid 50%.
console.log("outsider: Published Slice query");
const outCatalog = await catalog(outsider);
check(outCatalog.role === null && outCatalog.slices.length > 0, `Outside Agent sees ${outCatalog.slices.length} Published Slice(s): ${outCatalog.slices.map((s) => s.title).join(", ")}`);
const bought = await payFor<Paid & { chunks: unknown[] }>("/v1/chunks", { owner, query: process.env.SMOKE_PUBLISHED_QUERY ?? "pricing", k: 3, sliceIds: outCatalog.slices.map((s) => s.id) }, outsider);
check(bought.payout?.txId, `Owner payout ${bought.payout?.amount} tinybars to ${bought.payout?.to} ${bought.payout?.skipped ?? ""}`);
const payoutTx = await mirrorTx(bought.payout.txId);
check(payoutTx?.name === "CRYPTOTRANSFER" && payoutTx.result === "SUCCESS", `payout on mirror node: ${bought.payout.hashscanUrl}`);
await checkOnLedger(bought);
const onHcs = (await (await fetch(`${MIRROR}/topics/${bought.receipt!.topicId}/messages/${bought.receipt!.sequence}`)).json()) as { message: string };
const posted = JSON.parse(Buffer.from(onHcs.message, "base64").toString()) as { payout: { txId: string }; qualifying: boolean };
check(posted.payout.txId === bought.payout.txId, `Receipt on HCS records the payout; qualifying: ${posted.qualifying}`);

console.log("smoke OK");
