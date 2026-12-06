import express from "express";
import type { Deps } from "./adapters/types.js";

export function createApp(deps: Deps) {
  const app = express();
  app.use(express.json());

  app.get("/health", async (_req, res) => {
    const services = { chunkService: deps.chunkService, inferenceService: deps.inferenceService };
    const entries = Object.entries(services);
    const ok = await Promise.all(entries.map(([, svc]) => svc.health().catch(() => false)));
    const down = entries.filter((_, i) => !ok[i]).map(([name]) => name);
    if (down.length) return void res.status(503).json({ status: "degraded", down });
    res.json({ status: "ok" });
  });

  return app;
}
