import { Router, type Request, type Response } from "express";
import type { Deps } from "./adapters/types.js";
import { parseEnsName } from "./ens-name.js";
import { hederaSignature } from "./hedera-signing.js";
import { canRead, roleOf, rosterCache, type Role } from "./roster.js";

const HASHSCAN = "https://hashscan.io/testnet";
const MAX_K = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Caller (agent) routes: signed with the caller's Hedera key (ADR-0010). */
export function callerRoutes(deps: Deps, now: () => number) {
  const router = Router();
  const roster = rosterCache(deps.ens, now);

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

  // Direct Chunk API. Access Check first; a rejected caller pays nothing (payment lands in #6).
  router.post("/v1/chunks", hederaSignature(deps.mirrorNode, now), async (req, res) => {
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
    res.status(501).json({ error: "payment not wired yet (#6)", sliceIds: requested });
  });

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
  const k = b.k ?? 5;
  if (!Number.isInteger(k) || k < 1 || k > MAX_K) return `k must be 1..${MAX_K}`;
  // Slice ids go into the public HCS rejection record, so only well-formed ids, and a bounded number.
  if (b.sliceIds !== undefined && !(Array.isArray(b.sliceIds) && b.sliceIds.length <= MAX_K && b.sliceIds.every((id: unknown) => typeof id === "string" && UUID.test(id)))) {
    return `sliceIds must be at most ${MAX_K} Slice ids`;
  }
  return { owner, query: b.query, k, sliceIds: b.sliceIds };
}
