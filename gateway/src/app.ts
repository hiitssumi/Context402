import express, { type NextFunction, type Request, type Response } from "express";
import { InternalHttpError } from "./adapters/internal-http.js";
import type { Deps } from "./adapters/types.js";
import { ownerRoutes } from "./owner-routes.js";
import type { RawBodyRequest } from "./signing.js";

export interface AppOptions {
  /** Clock in ms; injectable for signature-skew tests. */
  now?: () => number;
}

export function createApp(deps: Deps, { now = Date.now }: AppOptions = {}) {
  const app = express();
  app.use(
    express.json({
      limit: "5mb",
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

  // Pass through Go-service statuses the caller should see: bad input (400) and
  // an unavailable upstream provider (502). Anything else is our 500.
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if ((err as { type?: string }).type === "entity.too.large") {
      return void res.status(413).json({ error: "request body too large (5mb limit, about 3.7MB of PDF)" });
    }
    if (err instanceof InternalHttpError && (err.status === 400 || err.status === 502)) {
      return void res.status(err.status).json({ error: err.detail });
    }
    next(err);
  });

  return app;
}
