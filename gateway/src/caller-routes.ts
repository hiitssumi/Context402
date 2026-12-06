import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader } from "@x402/core/http";
import type { PaymentPayload } from "@x402/core/types";
import { Router, type Request, type Response } from "express";
import type { ChunkHit, Deps, HederaAccountId, Slice } from "./adapters/types.js";
import { UpstreamError } from "./errors.js";
import { parseEnsName } from "./ens-name.js";
import { hederaSignature } from "./hedera-signing.js";
import { CHUNK_FETCH_PRICE, quoteBook, type Quote } from "./quotes.js";
import { canRead, roleOf, rosterCache, type Role } from "./roster.js";
import type { RawBodyRequest } from "./signing.js";

const HASHSCAN = "https://hashscan.io/testnet";
const MAX_K = 50;
const MAX_QUERY = 1000;
const FRESHNESS_NOTE = "as asserted by Owner";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Caller (agent) routes: signed with the caller's Hedera key (ADR-0010). */
export function callerRoutes(deps: Deps, now: () => number) {
  const router = Router();
  const roster = rosterCache(deps.ens, now);
  const quotes = quoteBook(now);

  /** The Owner's Slices this caller may read, and the caller's Role. */
  async function access(owner: string, account: string | null) {
    const [r, slices] = await Promise.all([roster(owner), deps.chunkService.listSlices(owner)]);
    const role = roleOf(r, account);
    return { role, readable: slices.filter((s) => canRead(s, role)) };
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

  // Direct Chunk API: Access Check → 402 Capped Quote → x402 payment → Chunks + HCS Receipt (ADR-0011).
  router.post("/v1/chunks", hederaSignature(deps.mirrorNode, now), async (req: RawBodyRequest, res) => {
    const body = parseChunksRequest(req);
    if (typeof body === "string") return void res.status(400).json({ error: body });
    const account: string = res.locals.account;
    const { role, readable } = await access(body.owner, account);

    const readableIds = new Set(readable.map((s) => s.id));
    const requested = body.sliceIds ?? [...readableIds];
    const denied = requested.length === 0 || requested.some((id) => !readableIds.has(id));
    if (denied) {
      const reason = requested.length === 0 ? "no readable Slices" : `role ${role?.name ?? "Outside Agent"} may not read requested Slices`;
      return reject(res, { owner: body.owner, account, role, sliceIds: body.sliceIds ?? [], reason });
    }

    const bodyHash = createHash("sha256").update(req.rawBody ?? "").digest("hex");
    const header = req.get("payment-signature");
    if (!header) return quote402(res, account, bodyHash);
    let payment: PaymentPayload;
    try {
      payment = decodePaymentSignatureHeader(header);
    } catch {
      return void res.status(400).json({ error: "malformed PAYMENT-SIGNATURE header" });
    }

    const quote = quotes.get(String(payment.accepted?.extra?.quoteId ?? ""));
    const problem = !quote
      ? "unknown or already used quote"
      : quote.expiresAt <= now()
        ? "quote expired"
        : quote.account !== account
          ? "quote belongs to another account"
          : quote.bodyHash !== bodyHash
            ? "quote was for a different request"
            : !isDeepStrictEqual(payment.accepted, quote.requirements)
              ? "payment does not match the quote"
              : null;
    if (problem || !quote) return quote402(res, account, bodyHash, problem!);
    quotes.take(quote.id);

    const verified = await deps.facilitator.verify(payment, quote.requirements).catch(upstream("facilitator"));
    if (!verified.valid) return quote402(res, account, bodyHash, `payment invalid: ${verified.reason ?? "unknown"}`);
    if (verified.payer !== account) return quote402(res, account, bodyHash, "payment must come from the signing account");

    // Fetch before settling: if the Chunk service fails, nothing is charged.
    const hits = await deps.chunkService.search(requested, body.query, body.k);
    const settled = await deps.facilitator.settle(payment, quote.requirements).catch(upstream("facilitator"));
    if (!settled.success || !settled.txId) return quote402(res, account, bodyHash, `settlement failed: ${settled.reason ?? "unknown"}`);

    const cited = new Map(readable.map((s) => [s.id, s]));
    const receipt = await writeReceipt({ quote, owner: body.owner, query: body.query, sliceIds: requested, hits, cited, settlementTx: settled.txId });
    res.set("PAYMENT-RESPONSE", encodePaymentResponseHeader({ success: true, transaction: settled.txId, network: quote.requirements.network, payer: account }));
    res.json({
      chunks: hits.map((h) => ({ ...h, citation: citation(cited.get(h.sliceId)!) })),
      charged: String(quote.amount),
      settlement: { txId: settled.txId, hashscanUrl: `${HASHSCAN}/transaction/${settled.txId}` },
      receipt,
    });
  });

  /** 402 with a fresh Capped Quote for this request; `error` says why an attached payment wasn't taken. */
  async function quote402(res: Response, account: HederaAccountId, bodyHash: string, error = "payment required") {
    const id = quotes.newId();
    const amount = CHUNK_FETCH_PRICE; // a Chunk query is one Chunk fetch Step
    const requirements = await deps.facilitator.requirements(amount, { quoteId: id }).catch(upstream("facilitator"));
    const quote = quotes.add({ id, account, bodyHash, amount, requirements });
    const required = { x402Version: 2, error, resource: { url: "/v1/chunks", description: "Context402 Chunk query" }, accepts: [requirements] };
    res.status(402).set("PAYMENT-REQUIRED", encodePaymentRequiredHeader(required));
    res.json({ ...required, quote: { id, account, amount: String(amount), expiresAt: new Date(quote.expiresAt).toISOString() } });
  }

  /** The public Receipt on HCS; null (logged) if HCS is down: the caller has paid, so the Chunks still go out. */
  async function writeReceipt(r: { quote: Quote; owner: string; query: string; sliceIds: string[]; hits: ChunkHit[]; cited: Map<string, Slice>; settlementTx: string }) {
    const price = String(r.quote.amount);
    const citedIds = [...new Set(r.hits.map((h) => h.sliceId))];
    const message = JSON.stringify({
      type: "receipt",
      quoteId: r.quote.id,
      owner: r.owner,
      account: r.quote.account,
      query: r.query,
      steps: [{ type: "chunk_fetch", cost: price, sliceIds: r.sliceIds }],
      price,
      charged: price,
      freshness: { note: FRESHNESS_NOTE, slices: citedIds.map((id) => ({ sliceId: id, sourceUpdatedAt: r.cited.get(id)!.sourceUpdatedAt })) },
      settlementTx: r.settlementTx,
      at: new Date(now()).toISOString(),
    });
    return deps.hedera.submitMessage(message).then(
      ({ topicId, sequence, txId }) => ({ topicId, sequence, txId, hashscanUrl: `${HASHSCAN}/transaction/${txId}` }),
      (err) => {
        console.error(`paid query ${r.quote.id} settled (${r.settlementTx}) but its Receipt was not written to HCS:`, err);
        return null;
      },
    );
  }

  /** 403 + public HCS rejection record; the HCS write failing never turns a rejection into an allow. */
  async function reject(res: Response, r: { owner: string; account: string; role: Role | null; sliceIds: string[]; reason: string }) {
    const message = JSON.stringify({ type: "rejection", ...r, role: r.role?.name ?? null, at: new Date(now()).toISOString() });
    const rejection = await deps.hedera.submitMessage(message).then(
      ({ topicId, sequence, txId }) => ({ topicId, sequence, txId, hashscanUrl: `${HASHSCAN}/transaction/${txId}` }),
      (err) => {
        console.error("rejection not recorded on HCS:", err);
        return null;
      },
    );
    res.status(403).json({ error: r.reason, rejection });
  }

  return router;
}

interface ChunksRequest {
  owner: string;
  query: string;
  k: number;
  sliceIds?: string[];
}

function parseChunksRequest(req: Request): ChunksRequest | string {
  const b = req.body ?? {};
  const owner = typeof b.owner === "string" ? parseEnsName(b.owner) : null;
  if (!owner) return "owner must be an ENS name";
  if (typeof b.query !== "string" || !b.query.trim()) return "query required";
  if (b.query.length > MAX_QUERY) return `query must be at most ${MAX_QUERY} characters`; // it goes on the public Receipt
  const k = b.k ?? 5;
  if (!Number.isInteger(k) || k < 1 || k > MAX_K) return `k must be 1..${MAX_K}`;
  // Slice ids go into the public HCS rejection record, so only well-formed ids, and a bounded number.
  if (b.sliceIds !== undefined && !(Array.isArray(b.sliceIds) && b.sliceIds.length <= MAX_K && b.sliceIds.every((id: unknown) => typeof id === "string" && UUID.test(id)))) {
    return `sliceIds must be at most ${MAX_K} Slice ids`;
  }
  return { owner, query: b.query, k, sliceIds: b.sliceIds };
}

const citation = (s: Slice) => ({ sliceId: s.id, title: s.title, sourceUrl: s.sourceUrl, sourceUpdatedAt: s.sourceUpdatedAt });
const upstream = (name: string) => (err: unknown): never => {
  throw new UpstreamError(name, err);
};
