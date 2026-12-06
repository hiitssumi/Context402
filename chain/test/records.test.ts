import { describe, expect, it } from "vitest";
import { parseRoles, planRecords, type OwnerSpec, type RootSpec } from "../src/records.js";

const site: RootSpec = {
  agentContext: "Context402: pay-per-query context for agents.",
  endpoints: { web: "https://context402.example/web", mcp: "https://context402.example/mcp" },
};

const acme: OwnerSpec = {
  label: "acme",
  demo: false,
  agentContext: "Acme's published handbook.",
  endpoints: { web: "https://context402.example/o/acme", mcp: "https://context402.example/o/acme/mcp" },
  roles: { employee: { tags: ["ops", "hr"], quota: 100 }, intern: { tags: ["ops"] } },
  payout: "0.0.1234",
  members: [
    { label: "alice", hederaAccount: "0.0.2001", role: "employee" },
    { label: "bob", hederaAccount: "0.0.2002", role: "intern" },
  ],
};

describe("planRecords", () => {
  it("gives the root its ENSIP-26 records, the Owner its Roster records, and each Member its account and Role", () => {
    expect(planRecords("context402.eth", site, [acme])).toEqual([
      {
        name: "context402.eth",
        texts: {
          "agent-context": site.agentContext,
          "agent-endpoint[web]": site.endpoints.web,
          "agent-endpoint[mcp]": site.endpoints.mcp,
        },
      },
      {
        name: "acme.context402.eth",
        texts: {
          "agent-context": "Acme's published handbook.",
          "agent-endpoint[web]": "https://context402.example/o/acme",
          "agent-endpoint[mcp]": "https://context402.example/o/acme/mcp",
          "context402-roles": '{"employee":{"tags":["ops","hr"],"quota":100},"intern":{"tags":["ops"]}}',
          "context402-members": "alice,bob",
          "context402-payout": "0.0.1234",
        },
      },
      { name: "alice.acme.context402.eth", texts: { "hedera-account": "0.0.2001", "context402-role": "employee" } },
      { name: "bob.acme.context402.eth", texts: { "hedera-account": "0.0.2002", "context402-role": "intern" } },
    ]);
  });

  it("labels a demo Owner and its Members as demo data", () => {
    const names = planRecords("context402.eth", site, [{ ...acme, demo: true }]);
    for (const n of names.slice(1)) expect(n.texts.description, n.name).toMatch(/^Demo data/);
    expect(names[0].texts.description).toBeUndefined();
  });

  it("uses whatever root name it is given", () => {
    expect(planRecords("c402-test.eth", site, [acme]).map((n) => n.name)).toEqual([
      "c402-test.eth",
      "acme.c402-test.eth",
      "alice.acme.c402-test.eth",
      "bob.acme.c402-test.eth",
    ]);
  });

  it("refuses an Owner whose Roster doesn't hold together", () => {
    const bad: [string, Partial<OwnerSpec>][] = [
      ["unknown role", { members: [{ label: "carol", hederaAccount: "0.0.1", role: "admin" }] }],
      ["duplicate member", { members: [acme.members[0], acme.members[0]] }],
      ["bad label", { label: "Acme Corp" }],
      ["bad member label", { members: [{ label: "a.b", hederaAccount: "0.0.1", role: "intern" }] }],
      ["bad payout", { payout: "0x1234" }],
      ["bad member account", { members: [{ label: "carol", hederaAccount: "carol", role: "intern" }] }],
      ["bad quota", { roles: { intern: { tags: ["ops"], quota: -1 } } }],
      ["no roles", { roles: {} }],
    ];
    for (const [why, patch] of bad) expect(() => planRecords("context402.eth", site, [{ ...acme, ...patch }]), why).toThrow();
  });
});

describe("parseRoles", () => {
  it("reads back what planRecords writes", () => {
    const roles = planRecords("context402.eth", site, [acme])[1].texts["context402-roles"];
    expect(parseRoles(roles)).toEqual(acme.roles);
  });

  it("rejects JSON that isn't a Role map", () => {
    for (const json of ["not json", "[]", '{"x":{}}', '{"x":{"tags":"ops"}}', '{"x":{"tags":[1]}}', '{"x":{"tags":[],"quota":1.5}}']) {
      expect(() => parseRoles(json), json).toThrow();
    }
  });
});
