import { describe, expect, it } from "vitest";
import { planRosterEdit, rosterProblems, type RosterState } from "../src/lib/roster";

const OWNER = "acme.context402.eth";
const current: RosterState = {
  roles: { employee: { tags: ["ops", "hr"], quota: 100 }, intern: { tags: ["handbook"] } },
  members: [
    { label: "alice", hederaAccount: "0.0.2001", role: "employee" },
    { label: "bob", hederaAccount: "0.0.2002", role: "intern" },
  ],
};

describe("planRosterEdit", () => {
  it("does nothing when nothing changed", () => {
    expect(planRosterEdit(OWNER, current, structuredClone(current))).toEqual([]);
  });

  it("adds a Member: creates its name, sets its records, then lists it on the Owner", () => {
    const desired = structuredClone(current);
    desired.members.push({ label: "carol", hederaAccount: "0.0.2003", role: "intern" });
    expect(planRosterEdit(OWNER, current, desired)).toEqual([
      { kind: "create", label: "carol" },
      { kind: "records", name: "carol.acme.context402.eth", texts: { "hedera-account": "0.0.2003", "context402-role": "intern" } },
      { kind: "records", name: OWNER, texts: { "context402-members": "alice,bob,carol" } },
    ]);
  });

  it("removes a Member: drops it from the Owner's list first, then deletes its name", () => {
    const desired = { ...structuredClone(current), members: [current.members[0]] };
    expect(planRosterEdit(OWNER, current, desired)).toEqual([
      { kind: "records", name: OWNER, texts: { "context402-members": "alice" } },
      { kind: "delete", label: "bob" },
    ]);
  });

  it("writes only the records that changed: a Role edit and a Member's new Role", () => {
    const desired = structuredClone(current);
    desired.roles.intern = { tags: ["handbook", "ops"], quota: 20 };
    desired.members[1].role = "employee";
    expect(planRosterEdit(OWNER, current, desired)).toEqual([
      { kind: "records", name: OWNER, texts: { "context402-roles": '{"employee":{"tags":["ops","hr"],"quota":100},"intern":{"tags":["handbook","ops"],"quota":20}}' } },
      { kind: "records", name: "bob.acme.context402.eth", texts: { "context402-role": "employee" } },
    ]);
  });

  it("writes a new Role before the Member that uses it", () => {
    const desired = structuredClone(current);
    desired.roles.contractor = { tags: ["ops"] };
    desired.members.push({ label: "dan", hederaAccount: "0.0.2004", role: "contractor" });
    expect(planRosterEdit(OWNER, current, desired).map((op) => (op.kind === "records" ? Object.keys(op.texts).join() : op.kind))).toEqual([
      "context402-roles",
      "create",
      "hedera-account,context402-role",
      "context402-members",
    ]);
  });

  it("refuses an edit with problems", () => {
    const desired = structuredClone(current);
    desired.members[0].role = "ghost";
    expect(() => planRosterEdit(OWNER, current, desired)).toThrow(/ghost/);
  });
});

describe("rosterProblems", () => {
  it("names every problem the editor should show", () => {
    expect(rosterProblems(current)).toEqual([]);
    expect(rosterProblems({ roles: {}, members: [] })).toEqual(["define at least one Role"]);
    expect(
      rosterProblems({
        roles: { "": { tags: [] }, ops: { tags: ["x"], quota: -2 } },
        members: [
          { label: "Alice", hederaAccount: "0.0.1", role: "ops" },
          { label: "bob", hederaAccount: "bob", role: "ops" },
          { label: "bob", hederaAccount: "0.0.3", role: "nope" },
        ],
      }),
    ).toEqual([
      "a Role needs a name",
      'Role "ops": quota must be a whole number ≥ 0',
      'Member "Alice": name must be lowercase letters, digits and hyphens',
      'Member "bob": "bob" is not a Hedera account (0.0.n)',
      'Member "bob" is listed twice',
      'Member "bob": Role "nope" does not exist',
    ]);
  });
});
