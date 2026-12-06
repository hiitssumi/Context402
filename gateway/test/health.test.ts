import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { fakeDeps } from "../src/adapters/fakes.js";

describe("GET /health", () => {
  it("returns ok when every adapter is healthy", async () => {
    const res = await request(createApp(fakeDeps())).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("returns 503 naming the Go service that is down", async () => {
    const deps = fakeDeps();
    deps.chunkService.healthy = false;
    const res = await request(createApp(deps)).get("/health");
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: "degraded", down: ["chunkService"] });
  });
});
