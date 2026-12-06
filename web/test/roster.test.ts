import { describe, expect, it } from "vitest";
import {
  addMember,
  addRole,
  memberName,
  parseMembersRecord,
  parseRolesRecord,
  parseRosterSnapshot,
  parseTags,
  planIsEmpty,
  planRosterWrites,
  removeMember,
  removeRole,
  renameRole,
  rolesRecord,
  rosterProblems,
  saveRoster,
  tagsText,
  type CurrentRoster,
  type Roster,
  type RosterPlan,
  type RosterTx,
} from "../src/roster.js";

const OWNER = "acme.context402.eth";

const roster: Roster = {
  roles: [
    { name: "employee", tags: ["ops", "hr"], quota: 100 },
    { name: "intern", tags: ["ops"] },
  ],
  members: [
    { label: "alice", hederaAccount: "0.0.2001", role: "employee" },
    { label: "bob", hederaAccount: "0.0.2002", role: "intern" },
  ],
};

/** The snapshot the dashboard would read back from the records `roster` writes. */
function snapshot(value: Roster): CurrentRoster {
  return parseRosterSnapshot(
    rolesRecord(value.roles),
    value.members.map((member) => member.label).join(","),
    Object.fromEntries(
      value.members.map((member) => [member.label, { hederaAccount: member.hederaAccount, role: member.role }]),
    ),
  );
}

describe("record parsing", () => {
  it("reads the Role map and a numeric-string quota", () => {
    expect(parseRolesRecord('{"employee":{"tags":["ops"],"quota":"5"}}')).toEqual([{ name: "employee", tags: ["ops"], quota: 5 }]);
  });

  it("treats null/empty records as no Roles and no Members", () => {
    expect(parseRolesRecord(null)).toEqual([]);
    expect(parseMembersRecord(null)).toEqual([]);
    expect(parseMembersRecord(" alice, bob ,,")).toEqual(["alice", "bob"]);
  });

  it("rejects malformed Role JSON instead of silently dropping it", () => {
    for (const json of [
      "{not json",
      "[]",
      '{"x":{"tags":"ops"}}',
      '{"x":{"tags":[],"quota":1.5}}',
      '{"x":{"tags":[],"quota":-1}}',
      '{"x":{"tags":[],"quota":null}}',
      '{"x":{"tags":[],"quota":""}}',
    ]) {
      expect(() => parseRolesRecord(json), json).toThrow();
    }
  });

  it("writes a canonical record: Roles and tags sorted, quota only when set", () => {
    const record = rolesRecord([
      { name: "intern", tags: ["z", "a"] },
      { name: "employee", tags: ["hr", "ops"], quota: 100 },
    ]);
    expect(record).toBe('{"employee":{"tags":["hr","ops"],"quota":100},"intern":{"tags":["a","z"]}}');
  });

  it("normalizes tag input", () => {
    expect(parseTags(" ops, finance ,, ops ")).toEqual(["ops", "finance"]);
    expect(tagsText(["ops", "finance"])).toBe("ops, finance");
  });
});

describe("planRosterWrites", () => {
  it("sends nothing when the records already match", () => {
    expect(planIsEmpty(planRosterWrites(OWNER, snapshot(roster), roster))).toBe(true);
  });

  it("does not rewrite a Role record that only changed order", () => {
    const reordered = { ...roster, roles: [roster.roles[1], roster.roles[0]] };
    expect(planIsEmpty(planRosterWrites(OWNER, snapshot(roster), reordered))).toBe(true);
  });

  it("does not rewrite a record whose Roles, tags and quota are already equivalent", () => {
    const current = parseRosterSnapshot(
      '{"intern":{"tags":["ops"]},"employee":{"quota":100,"tags":["hr","ops"]}}',
      "bob,alice",
      {
        alice: { hederaAccount: "0.0.2001", role: "employee" },
        bob: { hederaAccount: "0.0.2002", role: "intern" },
      },
    );
    expect(planIsEmpty(planRosterWrites(OWNER, current, roster))).toBe(true);
  });

  it("writes only the Roles record when a Role is added", () => {
    const next = { ...roster, roles: [...roster.roles, { name: "viewer", tags: ["public"] }] };
    const plan = planRosterWrites(OWNER, snapshot(roster), next);
    expect(plan.ownerWrites).toEqual([{ key: "context402-roles", value: rolesRecord(next.roles) }]);
    expect(plan.memberChanges).toEqual([]);
    expect(plan.removed).toEqual([]);
  });

  it("creates a new Member name and writes both of its records", () => {
    const next = addMember(roster, { label: "carol", hederaAccount: "0.0.2003", role: "intern" });
    const plan = planRosterWrites(OWNER, snapshot(roster), next);
    expect(plan.ownerWrites).toEqual([
      { key: "context402-members", value: "alice,bob,carol" },
    ]);
    expect(plan.memberChanges).toEqual([
      {
        label: "carol",
        name: "carol.acme.context402.eth",
        create: true,
        texts: [
          { key: "hedera-account", value: "0.0.2003" },
          { key: "context402-role", value: "intern" },
        ],
      },
    ]);
  });

  it("only drops a removed Member from context402-members", () => {
    const next = removeMember(roster, "bob");
    const plan = planRosterWrites(OWNER, snapshot(roster), next);
    expect(plan.ownerWrites).toEqual([{ key: "context402-members", value: "alice" }]);
    expect(plan.memberChanges).toEqual([]);
    expect(plan.removed).toEqual(["bob"]);
  });

  it("writes only the Member text record that changed", () => {
    const next = {
      ...roster,
      members: roster.members.map((member) => (member.label === "alice" ? { ...member, hederaAccount: "0.0.9999" } : member)),
    };
    const plan = planRosterWrites(OWNER, snapshot(roster), next);
    expect(plan.ownerWrites).toEqual([]);
    expect(plan.memberChanges).toEqual([
      {
        label: "alice",
        name: "alice.acme.context402.eth",
        create: false,
        texts: [{ key: "hedera-account", value: "0.0.9999" }],
      },
    ]);
  });

  it("renames a Role and reassigns its Members in one edit", () => {
    const next = renameRole(roster, "intern", "trainee");
    const plan = planRosterWrites(OWNER, snapshot(roster), next);
    expect(plan.ownerWrites).toEqual([{ key: "context402-roles", value: rolesRecord(next.roles) }]);
    expect(plan.memberChanges).toEqual([
      {
        label: "bob",
        name: "bob.acme.context402.eth",
        create: false,
        texts: [{ key: "context402-role", value: "trainee" }],
      },
    ]);
  });

  it("removes a Role and clears Members still assigned to it", () => {
    const next = removeRole(roster, "intern");
    expect(next.members.find((member) => member.label === "bob")?.role).toBe("");
    expect(rosterProblems(next)).toContain('Member bob: Role "" is not defined.');
  });

  it("adds a Role with a unique placeholder name", () => {
    const once = addRole(roster);
    const twice = addRole(once);
    expect(once.roles.at(-1)?.name).toBe("new-role");
    expect(twice.roles.at(-1)?.name).toBe("new-role-2");
  });
});

describe("validation", () => {
  it.each<[string, Partial<Roster>, RegExp]>([
    ["a bad label", { members: [{ label: "Alice", hederaAccount: "0.0.1", role: "employee" }] }, /lowercase letters/],
    ["a bad account", { members: [{ label: "carol", hederaAccount: "carol", role: "employee" }] }, /Hedera account/],
    ["an unknown Role", { members: [{ label: "carol", hederaAccount: "0.0.1", role: "admin" }] }, /is not defined/],
    ["a duplicate Member", { members: [...roster.members, roster.members[0]] }, /listed twice/],
    ["a bad quota", { roles: [{ name: "employee", tags: [], quota: 1.5 }] }, /whole number/],
    ["no Roles", { roles: [] }, /at least one Role/],
    ["duplicate Role names", { roles: [roster.roles[0], { ...roster.roles[0], tags: [] }] }, /defined twice/],
  ])("rejects %s", (_why, patch, message) => {
    const problems = rosterProblems({ ...roster, ...patch });
    expect(problems.some((problem) => message.test(problem))).toBe(true);
    expect(() => planRosterWrites(OWNER, snapshot(roster), { ...roster, ...patch })).toThrow();
  });

  it("accepts a quota of 0 and an unlimited Role", () => {
    expect(rosterProblems({ ...roster, roles: [{ name: "zero", tags: [], quota: 0 }, { name: "open", tags: [] }], members: [] })).toEqual([]);
  });

  it("names a Member under the Owner", () => {
    expect(memberName(OWNER, "alice")).toBe("alice.acme.context402.eth");
  });
});

describe("saveRoster", () => {
  it("validates first, passes the plan to the writer, and forwards tx updates", async () => {
    const next = addMember(roster, { label: "carol", hederaAccount: "0.0.2003", role: "intern" });
    const calls: { ownerName: string; plan: RosterPlan }[] = [];
    const events: RosterTx[] = [];
    const writer = {
      async apply(ownerName: string, plan: RosterPlan, onTx: (tx: RosterTx) => void) {
        calls.push({ ownerName, plan });
        onTx({ hash: "0xabc", label: "create carol", status: "pending" });
        onTx({ hash: "0xabc", label: "create carol", status: "confirmed" });
      },
    };

    const plan = await saveRoster(writer, OWNER, snapshot(roster), next, (tx) => events.push(tx));

    expect(calls).toHaveLength(1);
    expect(calls[0].ownerName).toBe(OWNER);
    expect(calls[0].plan).toEqual(plan);
    expect(plan.memberChanges[0]).toMatchObject({ label: "carol", create: true });
    expect(events.map((tx) => tx.status)).toEqual(["pending", "confirmed"]);
  });

  it("does not call the writer when nothing changed", async () => {
    let called = false;
    const writer = {
      async apply() {
        called = true;
      },
    };

    const plan = await saveRoster(writer, OWNER, snapshot(roster), roster);

    expect(called).toBe(false);
    expect(planIsEmpty(plan)).toBe(true);
  });

  it("rejects an invalid draft before calling the writer", async () => {
    let called = false;
    const writer = {
      async apply() {
        called = true;
      },
    };
    const bad = { ...roster, members: [{ label: "Carol", hederaAccount: "nope", role: "intern" }] };

    await expect(saveRoster(writer, OWNER, snapshot(roster), bad)).rejects.toThrow();
    expect(called).toBe(false);
  });
});
