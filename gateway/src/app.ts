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

  // A Go service rejecting input (400) is the caller's error, not ours.
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof InternalHttpError && err.status === 400) return void res.status(400).json({ error: err.detail });
    next(err);
  });

  return app;
}
