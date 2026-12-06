import express, { type NextFunction, type Request, type Response } from "express";
import { InternalHttpError } from "./adapters/internal-http.js";
import { ImportError } from "./import-error.js";
import type { Deps } from "./adapters/types.js";
import { callerRoutes } from "./caller-routes.js";
import { ledgerRoutes } from "./ledger-routes.js";
import { UpstreamError } from "./errors.js";
import { ownerRoutes } from "./owner-routes.js";
import type { RawBodyRequest } from "./signing.js";

export interface AppOptions {
  /** Clock in ms; injectable for signature-skew tests. */
  now?: () => number;
  /** Accounts the builders control: payers funded by them are non-qualifying (ADR-0013). */
  builderAccounts?: string[];
  /** The Gateway's own account (receives payments, sends Refunds and payouts). */
  gatewayAccount?: string;
  /** HCS topic the Gateway writes Receipts and rejections to (the ledger reads it back). */
  topicId?: string;
  /** Origin the browser SPA may call from (`*` allows any; ADR-0017). */
  corsOrigin?: string;
}

const BODY_LIMIT = "5mb";

export function createApp(
  deps: Deps,
  { now = Date.now, builderAccounts = [], gatewayAccount, topicId, corsOrigin = "*" }: AppOptions = {},
) {
  const app = express();

  // The Owner dashboard is a browser SPA calling the Gateway directly (ADR-0017). Only the
  // Owner routes it uses get CORS; the paid x402 routes stay origin-free. Signed requests
  // carry no cookies, so every request proves itself with its own signature.
  app.use((req, res, next) => {
    if (!isOwnerRoute(req.path)) return next();
    res.set("Access-Control-Allow-Origin", corsOrigin);
    res.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, OPTIONS");
    res.set("Access-Control-Allow-Headers", "content-type, x-c402-address, x-c402-ts, x-c402-sig");
    res.set("Access-Control-Max-Age", "600");
    res.vary("Origin");
    if (req.method === "OPTIONS") return void res.status(204).end();
    next();
  });

  app.use(
    express.json({
      limit: BODY_LIMIT,
      verify: (req, _res, buf) => {
        (req as RawBodyRequest).rawBody = buf;
      },
    }),
  );

  app.get("/health", async (_req, res) => {
    const services = { chunkService: deps.chunkService, inferenceService: deps.inferenceService };
    const entries = Object.entries(services);
    const ok = await Promise.all(entries.map(([, svc]) => svc.health().catch(() => false)));
    const down = entries.filter((_, i) => !ok[i]).map(([name]) => name);
    if (down.length) return void res.status(503).json({ status: "degraded", down });
    res.json({ status: "ok" });
  });

  app.use(ownerRoutes(deps, now));
  app.use(callerRoutes(deps, now, { builderAccounts, gatewayAccount: gatewayAccount ?? null }));
  app.use(ledgerRoutes(deps, now, { builderAccounts, gatewayAccount: gatewayAccount ?? null, topicId: topicId ?? null }));

  // Pass through Go-service statuses the caller should see: bad input (400) and
  // an unavailable upstream provider (502); ENS / mirror node down is 502. Anything else is our 500.
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if ((err as { type?: string }).type === "entity.too.large") {
      return void res.status(413).json({ error: `request body too large (limit ${BODY_LIMIT})` });
    }
    if (err instanceof ImportError) return void res.status(400).json({ error: err.message });
    if (err instanceof InternalHttpError && (err.status === 400 || err.status === 502)) {
      return void res.status(err.status).json({ error: err.detail });
    }
    if (err instanceof UpstreamError) {
      console.error(err, err.cause);
      return void res.status(502).json({ error: err.message });
    }
    next(err);
  });

  return app;
}

/** The Owner routes the dashboard calls (`/v1/owners/...`, `/v1/slices/...`). */
const isOwnerRoute = (path: string) => /^\/v1\/(owners|slices)(\/|$)/.test(path);
