// The Owner's Roles and Members as the editor holds them, and the ENS writes that turn one Roster into another.
import { isHederaAccount, isLabel, memberName, type MemberSpec, type Roles } from "../../../chain/src/records";

export type Member = MemberSpec;
export interface RosterState {
  roles: Roles;
  members: Member[];
}

/** One ENS write, signed by the Owner wallet, in the order given. */
export type RosterOp =
  | { kind: "create"; label: string }
  | { kind: "delete"; label: string }
  | { kind: "records"; name: string; texts: Record<string, string> };

/** Everything wrong with a Roster, in words the editor can show. */
export function rosterProblems({ roles, members }: RosterState): string[] {
  const problems: string[] = [];
  for (const [name, role] of Object.entries(roles)) {
    if (!name.trim()) problems.push("a Role needs a name");
    else if (role.quota !== undefined && !(Number.isInteger(role.quota) && role.quota >= 0)) problems.push(`Role "${name}": quota must be a whole number ≥ 0`);
  }
  const seen = new Set<string>();
  for (const m of members) {
    if (!isLabel(m.label)) problems.push(`Member "${m.label}": name must be lowercase letters, digits and hyphens`);
    if (!isHederaAccount(m.hederaAccount)) problems.push(`Member "${m.label}": "${m.hederaAccount}" is not a Hedera account (0.0.n)`);
    if (seen.has(m.label)) problems.push(`Member "${m.label}" is listed twice`);
    seen.add(m.label);
    if (!Object.hasOwn(roles, m.role)) problems.push(`Member "${m.label}": Role "${m.role}" does not exist`);
  }
  return problems;
}

/**
 * The writes that take `current` to `desired`, only for what changed. New Member names are created and
 * filled before the Owner lists them; removed ones are unlisted first, so the Gateway drops them, then deleted.
 */
export function planRosterEdit(ownerName: string, current: RosterState, desired: RosterState): RosterOp[] {
  const problems = rosterProblems(desired);
  if (problems.length) throw new Error(problems.join("; "));

  const before = new Map(current.members.map((m) => [m.label, m]));
  const after = new Set(desired.members.map((m) => m.label));
  const ops: RosterOp[] = [];
  for (const m of desired.members) {
    const was = before.get(m.label);
    if (!was) ops.push({ kind: "create", label: m.label });
    const texts = changed({ "hedera-account": was?.hederaAccount, "context402-role": was?.role }, { "hedera-account": m.hederaAccount, "context402-role": m.role });
    if (Object.keys(texts).length) ops.push({ kind: "records", name: memberName(ownerName, m.label), texts });
  }
  const ownerTexts = changed(
    { "context402-roles": JSON.stringify(current.roles), "context402-members": current.members.map((m) => m.label).join(",") },
    { "context402-roles": JSON.stringify(desired.roles), "context402-members": desired.members.map((m) => m.label).join(",") },
  );
  if (Object.keys(ownerTexts).length) ops.push({ kind: "records", name: ownerName, texts: ownerTexts });
  for (const m of current.members) if (!after.has(m.label)) ops.push({ kind: "delete", label: m.label });
  return ops;
}

function changed(before: Record<string, string | undefined>, after: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(after).filter(([k, v]) => before[k] !== v));
}
