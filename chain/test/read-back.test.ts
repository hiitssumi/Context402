import { describe, expect, it } from "vitest";
import { formatReadBack, readBack, type TextReader } from "../src/read-back.js";
import { planRecords, type OwnerSpec, type RootSpec } from "../src/records.js";

const site: RootSpec = {
  agentContext: "Context402",
  endpoints: { web: "https://context402.example/web", mcp: "https://context402.example/mcp" },
};
const demo: OwnerSpec = {
  label: "demo",
  demo: true,
  agentContext: "Demo Owner",
  endpoints: { web: "https://context402.example/o/demo", mcp: "https://context402.example/o/demo/mcp" },
  roles: { employee: { tags: ["ops", "hr"], quota: 50 }, intern: { tags: ["ops"], quota: 10 } },
  payout: "0.0.1234",
  members: [
    { label: "employee", hederaAccount: "0.0.2001", role: "employee" },
    { label: "intern", hederaAccount: "0.0.2002", role: "intern" },
  ],
};

/** A reader over in-memory records, recording which names were read. */
function fakeReader(records: Record<string, Record<string, string>>) {
  const read: string[] = [];
  const reader: TextReader = {
    async getTexts(name, keys) {
      read.push(name);
      return Object.fromEntries(keys.map((k) => [k, records[name]?.[k] ?? null]));
    },
  };
  return { reader, read };
}

function published(owners = [demo]) {
  return Object.fromEntries(planRecords("context402.eth", site, owners).map((n) => [n.name, n.texts]));
}

describe("readBack", () => {
  it("reads the root, each Owner, and the Members its own record lists, and finds no problems", async () => {
    const { reader, read } = fakeReader(published());
    const out = await readBack(reader, "context402.eth", ["demo"]);
    expect(read).toEqual(["context402.eth", "demo.context402.eth", "employee.demo.context402.eth", "intern.demo.context402.eth"]);
    expect(out.problems).toEqual([]);
    expect(out.names[1].texts["context402-members"]).toBe("employee,intern");
    expect(out.names[3].texts).toEqual({ "hedera-account": "0.0.2002", "context402-role": "intern", description: expect.stringMatching(/^Demo data/) });
  });

  it("reports missing records, a bad Roles JSON, and a Member whose Role isn't defined", async () => {
    const records = published();
    delete records["context402.eth"]["agent-endpoint[mcp]"];
    records["intern.demo.context402.eth"]["context402-role"] = "contractor";
    let out = await readBack(fakeReader(records).reader, "context402.eth", ["demo"]);
    expect(out.problems).toEqual([
      "context402.eth: agent-endpoint[mcp] is not set",
      'intern.demo.context402.eth: Role "contractor" is not in demo.context402.eth\'s context402-roles',
    ]);

    records["demo.context402.eth"]["context402-roles"] = "{oops";
    out = await readBack(fakeReader(records).reader, "context402.eth", ["demo"]);
    expect(out.problems).toContainEqual(expect.stringMatching(/^demo\.context402\.eth: context402-roles is not valid/));
  });

  it("reports an Owner name that has no records at all", async () => {
    const out = await readBack(fakeReader(published()).reader, "context402.eth", ["ghost"]);
    expect(out.problems).toContain("ghost.context402.eth: agent-context is not set");
  });

  it("lists accounts still holding the placeholder, without calling them problems", async () => {
    const records = published([{ ...demo, payout: "0.0.0", members: [{ ...demo.members[0], hederaAccount: "0.0.0" }, demo.members[1]] }]);
    const out = await readBack(fakeReader(records).reader, "context402.eth", ["demo"]);
    expect(out.problems).toEqual([]);
    expect(out.placeholders).toEqual(["demo.context402.eth: context402-payout", "employee.demo.context402.eth: hedera-account"]);
    expect(formatReadBack(out)).toContain("Placeholder accounts (0.0.0), not created yet:\n  demo.context402.eth: context402-payout");
  });
});

describe("formatReadBack", () => {
  it("prints every name with its records, then the problems", async () => {
    const out = await readBack(fakeReader(published()).reader, "context402.eth", ["demo"]);
    const text = formatReadBack(out);
    expect(text).toContain("employee.demo.context402.eth\n  hedera-account: 0.0.2001\n  context402-role: employee");
    expect(text).toMatch(/All records present\.$/);
    expect(formatReadBack({ ...out, problems: ["x: y is not set"] })).toMatch(/Problems:\n  x: y is not set$/);
  });
});
