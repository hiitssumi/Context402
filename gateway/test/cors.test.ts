import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { fakeDeps } from "../src/adapters/fakes.js";
import { createApp } from "../src/app.js";

const OWNER_PATH = "/v1/owners/demo.context402.eth/slices";
const SLICE_PATH = "/v1/slices/00000000-0000-4000-8000-000000000000";

let deps: ReturnType<typeof fakeDeps>;
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  deps = fakeDeps();
  app = createApp(deps, { now: () => 1_765_000_000_000 });
});

const preflight = (path: string, origin = "http://localhost:5173") =>
  request(app)
    .options(path)
    .set("Origin", origin)
    .set("Access-Control-Request-Method", "GET")
    .set("Access-Control-Request-Headers", "content-type,x-c402-address,x-c402-ts,x-c402-sig");

describe("CORS is scoped to the Owner dashboard routes", () => {
  it.each([OWNER_PATH, SLICE_PATH])("answers an unsigned preflight on %s with 204 and the browser headers", async (path) => {
    const res = await preflight(path);

    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe("*");
    expect(res.headers["access-control-allow-headers"]).toMatch(/x-c402-sig/i);
    expect(res.headers["access-control-allow-methods"]).toMatch(/PATCH/);
    expect(res.headers["access-control-max-age"]).toBe("600");
    expect(res.headers.vary).toMatch(/Origin/);
  });

  it("echoes a configured origin and still varies on it", async () => {
    app = createApp(deps, { now: () => 1_765_000_000_000, corsOrigin: "https://dashboard.example" });
    const res = await preflight(OWNER_PATH, "https://dashboard.example");

    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe("https://dashboard.example");
    expect(res.headers.vary).toMatch(/Origin/);
  });

  it("sets CORS headers on a real Owner response", async () => {
    const res = await request(app).get(OWNER_PATH).set("Origin", "http://localhost:5173");

    expect(res.status).toBe(401); // unsigned: the signature still gates the route
    expect(res.headers["access-control-allow-origin"]).toBe("*");
    expect(res.headers.vary).toMatch(/Origin/);
  });

  it.each([
    ["OPTIONS", "/v1/query"],
    ["POST", "/v1/query"],
  ])("adds no CORS headers to the paid route %s %s", async (method, path) => {
    const res = method === "OPTIONS" ? await preflight(path) : await request(app).post(path).send({});

    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    expect(res.headers["access-control-allow-headers"]).toBeUndefined();
    expect(res.headers["access-control-max-age"]).toBeUndefined();
  });

  it("adds no CORS headers to the public ledger page", async () => {
    const res = await request(app).get("/ledger").set("Origin", "http://localhost:5173");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
