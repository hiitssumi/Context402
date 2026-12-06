import { beforeEach, describe, expect, it } from "vitest";
import { callerWorld, employee, intern, OWNER, pay } from "./caller-world.js";

// Query Quota (#10): a Role's optional quota (queries per Member per UTC day) is enforced in the
// Access Check and counted only when a payment settles.
let w: Awaited<ReturnType<typeof callerWorld>>;
beforeEach(async () => {
  w = await callerWorld();
  w.deps.ens.set(OWNER, "context402-roles", JSON.stringify({ employee: { tags: ["handbook", "ops"] }, intern: { tags: ["handbook"], quota: 2 } }));
});

const body = { owner: OWNER, query: "paid leave", k: 3 };
const PATH = "/v1/chunks";
const paidQuery = async (who = intern) => (await w.quoteAndPay(who, PATH, body)).res.status;

describe("Query Quota", () => {
  it("rejects a Member over its Role's quota with 403 and an HCS record, before any price", async () => {
    expect(await paidQuery()).toBe(200);
    w.clock += 1000;
    expect(await paidQuery()).toBe(200);
    w.clock += 1000;
    const res = await w.call(intern, PATH, body);
    expect(res.status).toBe(403);
    expect(res.headers["payment-required"]).toBeUndefined();
    expect(res.body.error).toMatch(/Query Quota/);
    expect(res.body.rejection).toMatchObject({ topicId: "0.0.9000" });
    expect(JSON.parse(w.deps.hedera.messages.at(-1)!)).toMatchObject({ type: "rejection", account: intern.id, role: "intern" });
    expect(w.deps.facilitator.settled).toHaveLength(2);
  });

  it("doesn't count unpaid or expired quotes", async () => {
    for (let i = 0; i < 3; i++) {
      await w.quote(intern, PATH, body); // never paid
      w.clock += 1000;
    }
    const { accepted } = await w.quote(intern, PATH, body);
    w.clock += 121_000; // expires
    w.deps.facilitator.payer = intern.id;
    expect((await w.call(intern, PATH, body, pay(accepted))).status).toBe(402);
    expect(await paidQuery()).toBe(200);
    w.clock += 1000;
    expect(await paidQuery()).toBe(200);
  });

  it("doesn't count a payment that fails to settle", async () => {
    w.deps.facilitator.settleFails = true;
    expect(await paidQuery()).toBe(402);
    w.deps.facilitator.settleFails = false;
    w.clock += 1000;
    expect(await paidQuery()).toBe(200);
    w.clock += 1000;
    expect(await paidQuery()).toBe(200);
  });

  it("leaves Roles without a quota unlimited", async () => {
    for (let i = 0; i < 4; i++) {
      expect(await paidQuery(employee)).toBe(200);
      w.clock += 1000;
    }
  });

  it("starts over on the next UTC day", async () => {
    await paidQuery();
    w.clock += 1000;
    await paidQuery();
    w.clock += 24 * 3600 * 1000;
    expect(await paidQuery()).toBe(200);
  });

  it("counts orchestrated queries too", async () => {
    w.deps.inferenceService.script = [{ message: "a" }, { message: "b" }];
    const ask = { owner: OWNER, question: "leave?", maxSteps: 1 };
    expect((await w.quoteAndPay(intern, "/v1/query", ask)).res.status).toBe(200);
    w.clock += 1000;
    expect((await w.quoteAndPay(intern, "/v1/query", ask)).res.status).toBe(200);
    w.clock += 1000;
    expect((await w.call(intern, "/v1/query", ask)).status).toBe(403);
  });
});

describe("Query Quota parsing", () => {
  it("accepts a quota written as a string", async () => {
    w.deps.ens.set(OWNER, "context402-roles", JSON.stringify({ intern: { tags: ["handbook"], quota: "1" } }));
    expect(await paidQuery()).toBe(200);
    w.clock += 1000;
    expect((await w.call(intern, PATH, body)).status).toBe(403);
  });
});
