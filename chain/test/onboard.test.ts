import { describe, expect, it } from "vitest";
import { parseOnboardInput, planOnboard, type OnboardInput } from "../src/onboard.js";
import { parseRoles } from "../src/records.js";

const input: OnboardInput = {
  root: "context402.eth",
  label: "acme",
  ownerAddress: "0x1111111111111111111111111111111111111111",
  baseUrl: "https://context402.example/",
};

describe("parseOnboardInput", () => {
  it("normalizes the label and checksums the Owner address", () => {
    const parsed = parseOnboardInput({ ...input, label: "  Acme  " });
    expect(parsed.label).toBe("acme");
    expect(parsed.root).toBe("context402.eth");
    expect(parsed.baseUrl).toBe("https://context402.example");
    expect(parsed.ownerAddress).toMatch(/^0x[0-9a-fA-F]{40}$/);
  });

  it("rejects labels that cannot be an ENS label", () => {
    for (const label of ["", "Acme Corp", "acme.corp", "-acme", "acme-", "a".repeat(64)]) {
      expect(() => parseOnboardInput({ ...input, label }), label).toThrow();
    }
  });

  it("rejects an address that is not an EVM address", () => {
    expect(() => parseOnboardInput({ ...input, ownerAddress: "0x1234" })).toThrow(/EVM address/);
  });

  it("rejects an empty PUBLIC_BASE_URL", () => {
    expect(() => parseOnboardInput({ ...input, baseUrl: "" })).toThrow(/PUBLIC_BASE_URL/);
  });
});

describe("planOnboard", () => {
  it("creates, writes records and transfers a free name", () => {
    const plan = planOnboard(input, "free");
    expect(plan).toMatchObject({ ownerName: "acme.context402.eth", create: true, transfer: true, alreadyOnboarded: false });
    expect(plan.records).not.toBeNull();
  });

  it("writes the default Owner records: no demo description, a valid Role map, no Members", () => {
    const records = planOnboard(input, "free").records!;
    expect(records.name).toBe("acme.context402.eth");
    expect(records.texts.description).toBeUndefined();
    expect(records.texts["context402-members"]).toBe("");
    expect(records.texts["context402-payout"]).toBe("0.0.0");
    expect(records.texts["agent-endpoint[web]"]).toBe("https://context402.example/owners/acme");
    expect(records.texts["agent-endpoint[mcp]"]).toBe("https://context402.example/mcp?owner=acme");
    expect(parseRoles(records.texts["context402-roles"])).toEqual({ member: { tags: [] } });
  });

  it("finishes a partial run without creating the name again", () => {
    const plan = planOnboard(input, "builder");
    expect(plan).toMatchObject({ create: false, transfer: true, alreadyOnboarded: false });
    expect(plan.records?.name).toBe("acme.context402.eth");
  });

  it("does nothing when the Owner already holds the name", () => {
    const plan = planOnboard(input, "owner");
    expect(plan).toMatchObject({ create: false, transfer: false, alreadyOnboarded: true, records: null });
  });

  it("refuses a name held by another wallet", () => {
    expect(() => planOnboard(input, "other")).toThrow(/held by another wallet/);
  });
});
