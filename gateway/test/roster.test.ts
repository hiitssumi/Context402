import { describe, expect, it } from "vitest";
import { FakeEnsResolver } from "../src/adapters/fakes.js";
import { rosterCache } from "../src/roster.js";

describe("rosterCache", () => {
  it("keeps at most maxOwners Rosters, dropping the oldest, so arbitrary names can't grow it", async () => {
    const ens = new FakeEnsResolver();
    let reads = 0;
    const getText = ens.getText.bind(ens);
    ens.getText = async (name, key) => (key === "context402-roles" && reads++, getText(name, key));
    const roster = rosterCache(ens, () => 0, 60_000, 2);
    for (const o of ["a.eth", "b.eth", "c.eth", "b.eth", "c.eth"]) await roster(o);
    expect(reads).toBe(3);
    await roster("a.eth"); // evicted
    expect(reads).toBe(4);
  });
});
