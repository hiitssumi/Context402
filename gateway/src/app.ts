import express from "express";
import type { Deps } from "./adapters/types.js";

export function createApp(deps: Deps) {
  const app = express();
  app.use(express.json());

  app.get("/health", async (_req, res) => {
    const checks = { chunkService: deps.chunkService, inferenceService: deps.inferenceService };
    const results = await Promise.all(
      Object.entries(checks).map(async ([name, svc]) => [name, await svc.health().catch(() => false)] as const),
    );
    const down = results.filter(([, ok]) => !ok).map(([name]) => name);
    if (down.length) return void res.status(503).json({ status: "degraded", down });
    res.json({ status: "ok" });
  });

  return app;
}
