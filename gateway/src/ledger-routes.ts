import { Router } from "express";
import type { Deps, HederaAccountId } from "./adapters/types.js";
import { buildLedger, ledgerPage, type Ledger } from "./ledger.js";
import { qualifyingCheck } from "./qualifying.js";

const CACHE_MS = 30_000;

/** Public, unsigned: the Gateway's books as JSON and as a page (ADR-0015). */
export function ledgerRoutes(deps: Deps, now: () => number, opts: { builderAccounts: HederaAccountId[]; gatewayAccount: HederaAccountId | null; topicId: string | null }) {
  const router = Router();
  const isQualifying = qualifyingCheck(deps.mirrorNode, opts.builderAccounts, opts.gatewayAccount);
  let cached: { at: number; ledger: Promise<Ledger> } | null = null;

  function ledger(): Promise<Ledger> | null {
    if (!opts.gatewayAccount || !opts.topicId) return null;
    if (cached && now() - cached.at < CACHE_MS) return cached.ledger;
    const built = buildLedger({ mirror: deps.mirrorNode, topicId: opts.topicId, gateway: opts.gatewayAccount, isQualifying, now });
    cached = { at: now(), ledger: built };
    built.catch(() => {
      if (cached?.ledger === built) cached = null; // a failed build isn't cached
    });
    return built;
  }

  router.get("/v1/ledger", async (_req, res) => {
    const l = ledger();
    if (!l) return void res.status(503).json({ error: "ledger not configured (GATEWAY_ACCOUNT_ID, HCS_TOPIC_ID)" });
    res.json(await l);
  });

  router.get("/ledger", async (_req, res) => {
    const l = ledger();
    if (!l) return void res.status(503).type("text").send("ledger not configured");
    res.type("html").send(ledgerPage(await l));
  });

  return router;
}
