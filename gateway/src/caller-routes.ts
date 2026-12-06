import { Router, type Request, type Response } from "express";
import type { ChunkHit, Deps, HederaAccountId, Slice, Tinybars } from "./adapters/types.js";
import { parseEnsName } from "./ens-name.js";
import { hederaSignature } from "./hedera-signing.js";
import { CHUNK_FETCH_PRICE, chunkFetchStep, INFERENCE_PRICE, orchestrate, type Step } from "./orchestrator.js";
import { x402Payments, type Transfer } from "./payment.js";
import { qualifyingCheck } from "./qualifying.js";
import { quotaBook } from "./quota.js";
import type { Quote } from "./quotes.js";
import { canRead, roleOf, rosterCache, type Role } from "./roster.js";
import type { RawBodyRequest } from "./signing.js";

const hashscan = (txId: string) => `https://hashscan.io/testnet/transaction/${txId}`;
const MAX_K = 50;
const MAX_QUERY = 1000;
const MAX_STEPS = 20;
const DEFAULT_STEPS = 10;
const FRESHNESS_NOTE = "as asserted by Owner";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Caller (agent) routes: signed with the caller's Hedera key (ADR-0010), paid over x402 (ADR-0011). */
export function callerRoutes(deps: Deps, now: () => number, opts: { builderAccounts: HederaAccountId[]; gatewayAccount: HederaAccountId | null }) {
  const router = Router();
  const roster = rosterCache(deps.ens, now);
  const { paid, refund: sendRefund, payout: sendPayout } = x402Payments(deps, now);
  const isQualifying = qualifyingCheck(deps.mirrorNode, opts.builderAccounts, opts.gatewayAccount);
  const quotas = quotaBook(now);

  /** The Owner's Slices this caller may read, and the caller's Role. */
  async function access(owner: string, account: string | null) {
    const [r, slices] = await Promise.all([roster(owner), deps.chunkService.listSlices(owner)]);
    const role = roleOf(r, account);
    return { role, readable: slices.filter((s) => canRead(s, role)), payout: r.payout };
  }

  /** Access Check for `requested` Slices (default: all readable). Sends the 403 + HCS rejection itself; null then. */
  async function check(res: Response, owner: string, account: HederaAccountId, requested?: string[]) {
    const { role, readable, payout } = await access(owner, account);
    if (role?.quota !== undefined && quotas.used(owner, account) >= role.quota) {
      await reject(res, { owner, account, role, sliceIds: requested ?? [], reason: `Query Quota of ${role.quota} per day used up` });
      return null;
    }
    const readableIds = new Set(readable.map((s) => s.id));
    const sliceIds = requested ?? [...readableIds];
    if (sliceIds.length > 0 && sliceIds.every((id) => readableIds.has(id))) {
      const slices = new Map(readable.map((s) => [s.id, s]));
      /** A Chunk search over the allowed Slices; hits outside them (never expected) are dropped before any charge. */
      const search = async (query: string, k: number) => (await deps.chunkService.search(sliceIds, query, k)).filter((h) => slices.has(h.sliceId));
      /** Counts a paid query against the Role's Query Quota (call once its payment has settled). */
      const countPaid = () => {
        if (role?.quota !== undefined) quotas.count(owner, account);
      };
      return { slices, search, payout, outsideAgent: role === null, countPaid };
    }
    const reason = sliceIds.length === 0 ? "no readable Slices" : `role ${role?.name ?? "Outside Agent"} may not read requested Slices`;
    await reject(res, { owner, account, role, sliceIds: requested ?? [], reason });
    return null;
  }

  // Free catalog: signature optional; unsigned = Outside Agent view.
  router.get("/v1/owners/:ens/catalog", hederaSignature(deps.mirrorNode, now, { optional: true }), async (req, res) => {
    const owner = parseEnsName(req.params.ens as string);
    if (!owner) return void res.status(400).json({ error: "invalid ENS name" });
    const account: string | null = res.locals.account;
    const { role, readable } = await access(owner, account);
    const slices = readable.map(({ id, title, tags, visibility, sourceUpdatedAt, demo }) => ({ id, title, tags, visibility, sourceUpdatedAt, demo }));
    res.json({ owner, account, role: role?.name ?? null, slices });
  });

  // Direct Chunk API: one Chunk fetch Step, its price is the cap (ADR-0011).
  router.post("/v1/chunks", hederaSignature(deps.mirrorNode, now), async (req: RawBodyRequest, res) => {
    const body = parseChunksRequest(req);
    if (typeof body === "string") return void res.status(400).json({ error: body });
    const account: string = res.locals.account;
    const allowed = await check(res, body.owner, account, body.sliceIds);
    if (!allowed) return;

    const price = { cap: CHUNK_FETCH_PRICE, resource: "/v1/chunks", description: "Context402 Chunk query" };
    const done = await paid(req, res, account, price, () => allowed.search(body.query, body.k));
    if (!done) return;
    allowed.countPaid();
    const hits = done.result;
    const steps: Step[] = [chunkFetchStep(hits)];
    const share = await ownerShare(done.quote, done.quote.amount, hits, allowed);
    const receipt = await writeReceipt(done.quote, { owner: body.owner, query: body.query, steps, charged: done.quote.amount, hits, slices: allowed.slices, settlementTx: done.settlementTx, ...share });
    res.json({
      chunks: hits.map((h) => ({ ...h, citation: citation(allowed.slices.get(h.sliceId)!) })),
      charged: String(done.quote.amount),
      settlement: { txId: done.settlementTx, hashscanUrl: hashscan(done.settlementTx) },
      payout: withLink(share.payout),
      receipt,
    });
  });

  // Orchestrated query: metered Steps up to the Capped Quote, unused value refunded on-chain (ADR-0002, ADR-0012).
  router.post("/v1/query", hederaSignature(deps.mirrorNode, now), async (req: RawBodyRequest, res) => {
    const body = parseQueryRequest(req);
    if (typeof body === "string") return void res.status(400).json({ error: body });
    const account: string = res.locals.account;
    const allowed = await check(res, body.owner, account);
    if (!allowed) return;

    const price = { cap: BigInt(body.maxSteps) * INFERENCE_PRICE, resource: "/v1/query", description: `Context402 query, up to ${body.maxSteps} Steps` };
    const done = await paid(req, res, account, price, (quote) =>
      orchestrate({
        inference: deps.inferenceService,
        sessionId: quote.id,
        question: body.question,
        cap: quote.amount,
        search: allowed.search,
      }),
    );
    if (!done) return;
    allowed.countPaid();
    const { answer, partial, steps, charged, hits } = done.result;
    const refund = partial ? null : await sendRefund(done.quote, charged);
    const share = await ownerShare(done.quote, charged, hits, allowed);
    const receipt = await writeReceipt(done.quote, { owner: body.owner, query: body.question, steps, charged, hits, slices: allowed.slices, settlementTx: done.settlementTx, refund, partial, ...share });
    res.json({
      answer,
      partial,
      citations: [...new Set(hits.map((h) => h.sliceId))].map((id) => citation(allowed.slices.get(id)!)),
      // The Chunks the model was given: the content of a partial result.
      chunks: hits.map((h) => ({ ...h, citation: citation(allowed.slices.get(h.sliceId)!) })),
      steps,
      charged: String(charged),
      refund: withLink(refund),
      settlement: { txId: done.settlementTx, hashscanUrl: hashscan(done.settlementTx) },
      payout: withLink(share.payout),
      receipt,
    });
  });

  /**
   * The Owner's 50% when an Outside Agent's query read a Published Slice (Members pay from the Owner's
   * own Budget Wallets, so their queries pay out nothing), and whether the payment is Qualifying Revenue (ADR-0013).
   */
  async function ownerShare(quote: Quote, charged: Tinybars, hits: ChunkHit[], allowed: { slices: Map<string, Slice>; payout: HederaAccountId | null; outsideAgent: boolean }) {
    const paysOwner = allowed.outsideAgent && hits.some((h) => allowed.slices.get(h.sliceId)?.visibility === "published");
    const [payout, qualifying] = await Promise.all([paysOwner ? sendPayout(quote, allowed.payout, charged) : null, isQualifying(quote.account)]);
    return { payout, qualifying };
  }

  /** The public Receipt on HCS; null (logged) if HCS is down: the caller has paid, so the result still goes out. */
  function writeReceipt(
    quote: Quote,
    r: {
      owner: string;
      query: string;
      steps: Step[];
      charged: Tinybars;
      hits: ChunkHit[];
      slices: Map<string, Slice>;
      settlementTx: string;
      refund?: Transfer | null;
      partial?: boolean;
      payout: Transfer | null;
      qualifying: boolean;
    },
  ) {
    const citedIds = [...new Set(r.hits.map((h) => h.sliceId))];
    const message = JSON.stringify({
      type: "receipt",
      quoteId: quote.id,
      owner: r.owner,
      account: quote.account,
      query: r.query,
      steps: r.steps,
      price: String(quote.amount),
      charged: String(r.charged),
      refund: r.refund ?? null,
      partial: r.partial ?? false,
      payout: r.payout,
      qualifying: r.qualifying,
      freshness: { note: FRESHNESS_NOTE, slices: citedIds.map((id) => ({ sliceId: id, sourceUpdatedAt: r.slices.get(id)!.sourceUpdatedAt })) },
      settlementTx: r.settlementTx,
      at: new Date(now()).toISOString(),
    });
    return publish(message, `paid query ${quote.id} settled (${r.settlementTx}) but its Receipt was not written to HCS`);
  }

  /** 403 + public HCS rejection record; the HCS write failing never turns a rejection into an allow. */
  async function reject(res: Response, r: { owner: string; account: string; role: Role | null; sliceIds: string[]; reason: string }) {
    const message = JSON.stringify({ type: "rejection", ...r, role: r.role?.name ?? null, at: new Date(now()).toISOString() });
    res.status(403).json({ error: r.reason, rejection: await publish(message, "rejection not recorded on HCS") });
  }

  /** Writes a public record to HCS; on failure logs `failure` and returns null (never a fake link). */
  function publish(message: string, failure: string) {
    return deps.hedera.submitMessage(message).then(
      ({ topicId, sequence, txId }) => ({ topicId, sequence, txId, hashscanUrl: hashscan(txId) }),
      (err) => {
        console.error(`${failure}:`, err);
        return null;
      },
    );
  }

  return router;
}

function parseOwnerAndText(b: Record<string, unknown>, field: "query" | "question") {
  const owner = typeof b.owner === "string" ? parseEnsName(b.owner) : null;
  if (!owner) return "owner must be an ENS name";
  const text = b[field];
  if (typeof text !== "string" || !text.trim()) return `${field} required`;
  if (text.length > MAX_QUERY) return `${field} must be at most ${MAX_QUERY} characters`; // it goes on the public Receipt
  return { owner, text };
}

function parseChunksRequest(req: Request) {
  const b = req.body ?? {};
  const base = parseOwnerAndText(b, "query");
  if (typeof base === "string") return base;
  const k = b.k ?? 5;
  if (!Number.isInteger(k) || k < 1 || k > MAX_K) return `k must be 1..${MAX_K}`;
  // Slice ids go into the public HCS rejection record, so only well-formed ids, and a bounded number.
  if (b.sliceIds !== undefined && !(Array.isArray(b.sliceIds) && b.sliceIds.length <= MAX_K && b.sliceIds.every((id: unknown) => typeof id === "string" && UUID.test(id)))) {
    return `sliceIds must be at most ${MAX_K} Slice ids`;
  }
  return { owner: base.owner, query: base.text, k: k as number, sliceIds: b.sliceIds as string[] | undefined };
}

function parseQueryRequest(req: Request) {
  const b = req.body ?? {};
  const base = parseOwnerAndText(b, "question");
  if (typeof base === "string") return base;
  const maxSteps = b.maxSteps ?? DEFAULT_STEPS;
  if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > MAX_STEPS) return `maxSteps must be 1..${MAX_STEPS}`;
  return { owner: base.owner, question: base.text, maxSteps: maxSteps as number };
}

/** Adds the HashScan link to a Refund or payout that has a transaction. */
const withLink = <T extends object>(x: T | null) => (x && "txId" in x ? { ...x, hashscanUrl: hashscan(x.txId as string) } : x);
const citation = (s: Slice) => ({ sliceId: s.id, title: s.title, sourceUrl: s.sourceUrl, sourceUpdatedAt: s.sourceUpdatedAt });
