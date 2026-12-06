// The Owner's Roles and Members as the editor holds them, and the ENS writes that turn one Roster into another.
import { memberName, rosterProblems as chainRosterProblems, type MemberSpec, type Roles } from "../../../chain/src/records";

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
export const rosterProblems = ({ roles, members }: RosterState) => chainRosterProblems(roles, members);

/**
 * The writes that take `current` to `desired`, only for what changed. Roles go first; new Member names are
 * created and filled before the Owner lists them; removed ones are unlisted first, so the Gateway drops them,
 * then deleted.
 */
export function planRosterEdit(ownerName: string, current: RosterState, desired: RosterState): RosterOp[] {
  const problems = rosterProblems(desired);
  if (problems.length) throw new Error(problems.join("; "));

  const before = new Map(current.members.map((m) => [m.label, m]));
  const after = new Set(desired.members.map((m) => m.label));
  const ops: RosterOp[] = [];
  // Roles first, so no Member record ever names a Role the Gateway can't find yet.
  const roles = JSON.stringify(desired.roles);
  if (roles !== JSON.stringify(current.roles)) ops.push({ kind: "records", name: ownerName, texts: { "context402-roles": roles } });
  for (const m of desired.members) {
    const was = before.get(m.label);
    if (!was) ops.push({ kind: "create", label: m.label });
    const texts = changed({ "hedera-account": was?.hederaAccount, "context402-role": was?.role }, { "hedera-account": m.hederaAccount, "context402-role": m.role });
    if (Object.keys(texts).length) ops.push({ kind: "records", name: memberName(ownerName, m.label), texts });
  }
  const list = desired.members.map((m) => m.label).join(",");
  if (list !== current.members.map((m) => m.label).join(",")) ops.push({ kind: "records", name: ownerName, texts: { "context402-members": list } });
  for (const m of current.members) if (!after.has(m.label)) ops.push({ kind: "delete", label: m.label });
  return ops;
}

function changed(before: Record<string, string | undefined>, after: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(after).filter(([k, v]) => before[k] !== v));
}
