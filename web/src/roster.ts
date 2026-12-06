// Roles and Roster editing, separate from React and chain calls so it can be tested alone.
// The record formats are the ones in chain/src/records.ts and gateway/src/roster.ts.

/** A Role as the Owner defines it: a name, the Slice tags it may read, and an optional Query Quota. */
export interface Role {
  name: string;
  tags: string[];
  quota?: number;
}

/** One Member on the Roster: its label under the Owner name and its Hedera account and Role. */
export interface Member {
  label: string;
  hederaAccount: string;
  role: string;
}

export interface Roster {
  roles: Role[];
  members: Member[];
}

/** A Member as it currently reads from ENS; records can be missing or malformed. */
export interface CurrentMember {
  label: string;
  hederaAccount: string | null;
  role: string | null;
}

export interface CurrentRoster {
  roles: Role[];
  /** The raw `context402-roles` JSON, so an unchanged record is not rewritten. */
  rolesRecord: string | null;
  members: CurrentMember[];
  /** The raw `context402-members` list. */
  membersRecord: string | null;
}

export interface TextWrite {
  key: string;
  value: string;
}

export interface MemberChange {
  label: string;
  name: string;
  /** True when the Member name does not exist yet and must be created. */
  create: boolean;
  /** Only the records whose value changed (both for a new Member). */
  texts: TextWrite[];
}

export interface RosterPlan {
  ownerWrites: TextWrite[];
  memberChanges: MemberChange[];
  /** Labels dropped from `context402-members`; their ENS names are left in place. */
  removed: string[];
}

export interface RosterTx {
  hash: string;
  label: string;
  status: "pending" | "confirmed";
}

export interface RosterWriter {
  apply(ownerName: string, plan: RosterPlan, onTx: (tx: RosterTx) => void): Promise<void>;
}

export class RosterError extends Error {
  readonly problems: string[];

  constructor(problems: string[]) {
    super(problems.join(" "));
    this.name = "RosterError";
    this.problems = problems;
  }
}

const LABEL = /^[a-z0-9-]+$/;
const ACCOUNT = /^\d+\.\d+\.\d+$/;

/** Locale-independent ordering, so the canonical ENS text is the same everywhere. */
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const memberName = (owner: string, label: string) => `${label}.${owner}`;

/** The hint shown when the connected wallet does not hold the Owner name it entered. */
export const onboardingHint = (name: string, address: string): string =>
  `This wallet does not hold ${name}. If you do not have an Owner name yet, ask the builders to onboard you: cd chain && npm run onboard -- your-label ${address}`;

/** Parses the `context402-roles` record; null/empty means no Roles, malformed JSON throws. */
export function parseRolesRecord(json: string | null): Role[] {
  if (!json) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new RosterError(["context402-roles is not valid JSON."]);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new RosterError(["context402-roles must be a JSON object of Roles."]);
  }

  const roles: Role[] = [];
  for (const [rawName, rawRole] of Object.entries(parsed)) {
    const name = rawName.trim();
    if (!name) throw new RosterError(["A Role name is empty."]);
    const { tags, quota } = (rawRole ?? {}) as { tags?: unknown; quota?: unknown };
    if (!Array.isArray(tags) || !tags.every((tag) => typeof tag === "string")) {
      throw new RosterError([`Role ${name}: tags must be a list of strings.`]);
    }
    let parsedQuota: number | undefined;
    if (quota !== undefined) {
      const raw = typeof quota === "string" ? quota.trim() : quota;
      const value = typeof raw === "number" ? raw : typeof raw === "string" && raw !== "" ? Number(raw) : Number.NaN;
      if (!Number.isInteger(value) || value < 0) {
        throw new RosterError([`Role ${name}: quota must be a whole number of 0 or more.`]);
      }
      parsedQuota = value;
    }
    roles.push(parsedQuota === undefined ? { name, tags } : { name, tags, quota: parsedQuota });
  }
  return roles;
}

/** Parses the comma-separated `context402-members` list. */
export function parseMembersRecord(list: string | null): string[] {
  if (!list) return [];
  return list
    .split(",")
    .map((label) => label.trim())
    .filter(Boolean);
}

/** Builds the current Roster from the three ENS records the Gateway reads. */
export function parseRosterSnapshot(
  rolesJson: string | null,
  membersList: string | null,
  memberTexts: Record<string, { hederaAccount: string | null; role: string | null }>,
): CurrentRoster {
  const labels = parseMembersRecord(membersList);
  return {
    roles: parseRolesRecord(rolesJson),
    rolesRecord: rolesJson,
    members: labels.map((label) => ({
      label,
      hederaAccount: memberTexts[label]?.hederaAccount ?? null,
      role: memberTexts[label]?.role ?? null,
    })),
    membersRecord: membersList,
  };
}

/** Trims a Role and drops duplicate or blank tags. */
export function normalizeRole(role: Role): Role {
  const tags = [...new Set(role.tags.map((tag) => tag.trim()).filter(Boolean))];
  const name = role.name.trim();
  return role.quota === undefined ? { name, tags } : { name, tags, quota: role.quota };
}

export function normalizeMember(member: Member): Member {
  return {
    label: member.label.trim(),
    hederaAccount: member.hederaAccount.trim(),
    role: member.role.trim(),
  };
}

export function normalizeRoster(roster: Roster): Roster {
  return { roles: roster.roles.map(normalizeRole), members: roster.members.map(normalizeMember) };
}

/** The problems that would make the Gateway ignore a Role or Member; empty means valid. */
export function rosterProblems(roster: Roster): string[] {
  const { roles, members } = normalizeRoster(roster);
  const problems: string[] = [];
  const roleNames = new Set<string>();
  if (!roles.length) problems.push("Define at least one Role.");

  for (const role of roles) {
    if (!role.name) problems.push("A Role needs a name.");
    else if (roleNames.has(role.name)) problems.push(`Role ${role.name} is defined twice.`);
    else roleNames.add(role.name);
    if (role.quota !== undefined && (!Number.isInteger(role.quota) || role.quota < 0)) {
      problems.push(`Role ${role.name || "(unnamed)"}: quota must be a whole number of 0 or more.`);
    }
  }

  const labels = new Set<string>();
  for (const member of members) {
    if (!LABEL.test(member.label)) problems.push(`Member label "${member.label}" must be lowercase letters, digits and hyphens.`);
    else if (labels.has(member.label)) problems.push(`Member ${member.label} is listed twice.`);
    else labels.add(member.label);
    if (!ACCOUNT.test(member.hederaAccount)) problems.push(`Member ${member.label}: account must be a Hedera account (0.0.n).`);
    if (!roleNames.has(member.role)) problems.push(`Member ${member.label}: Role "${member.role}" is not defined.`);
  }
  return problems;
}

export function assertRoster(roster: Roster): Roster {
  const normalized = normalizeRoster(roster);
  const problems = rosterProblems(normalized);
  if (problems.length) throw new RosterError(problems);
  return normalized;
}

/** The canonical `context402-roles` JSON: sorted by Role name so a reorder writes nothing. */
export function rolesRecord(roles: Role[]): string {
  const byName = [...roles].map(normalizeRole).sort((a, b) => compare(a.name, b.name));
  const out: Record<string, { tags: string[]; quota?: number }> = {};
  for (const role of byName) {
    const tags = [...role.tags].sort((a, b) => compare(a, b));
    out[role.name] = role.quota === undefined ? { tags } : { tags, quota: role.quota };
  }
  return JSON.stringify(out);
}

/** The canonical `context402-members` list: sorted labels, so a reorder writes nothing. */
export function membersRecordFromLabels(labels: string[]): string {
  return [...new Set(labels.map((label) => label.trim()).filter(Boolean))].sort().join(",");
}

export function membersRecord(members: Member[]): string {
  return membersRecordFromLabels(members.map((member) => member.label));
}

export function planIsEmpty(plan: RosterPlan): boolean {
  return plan.ownerWrites.length === 0 && plan.memberChanges.length === 0;
}

/**
 * The minimal ENS writes that turn `current` into `next`: owner records only when their
 * canonical text changed, Member names only when missing, and each Member name only the
 * text records that changed. A removed Member is only dropped from `context402-members`.
 */
export function planRosterWrites(ownerName: string, current: CurrentRoster, next: Roster): RosterPlan {
  const desired = assertRoster(next);
  const ownerWrites: TextWrite[] = [];

  const desiredRoles = rolesRecord(desired.roles);
  const currentRoles = current.rolesRecord === null ? null : rolesRecord(current.roles);
  if (desiredRoles !== currentRoles) ownerWrites.push({ key: "context402-roles", value: desiredRoles });

  const desiredMembers = membersRecord(desired.members);
  const currentMembers = membersRecordFromLabels(current.members.map((member) => member.label));
  if (desiredMembers !== currentMembers) ownerWrites.push({ key: "context402-members", value: desiredMembers });

  const memberChanges: MemberChange[] = [];
  for (const member of [...desired.members].sort((a, b) => compare(a.label, b.label))) {
    const existing = current.members.find((m) => m.label === member.label);
    const texts: TextWrite[] = [];
    if (!existing || existing.hederaAccount !== member.hederaAccount) {
      texts.push({ key: "hedera-account", value: member.hederaAccount });
    }
    if (!existing || existing.role !== member.role) {
      texts.push({ key: "context402-role", value: member.role });
    }
    if (texts.length) memberChanges.push({ label: member.label, name: memberName(ownerName, member.label), create: !existing, texts });
  }

  const desiredLabels = new Set(desired.members.map((member) => member.label));
  const removed = current.members
    .map((member) => member.label)
    .filter((label) => !desiredLabels.has(label))
    .sort();

  return { ownerWrites, memberChanges, removed };
}

/**
 * Plans and applies a save through a writer (the real ENS writer in the app, a mock in
 * tests). Validation happens before the first transaction; a no-op save sends nothing.
 */
export async function saveRoster(
  writer: RosterWriter,
  ownerName: string,
  current: CurrentRoster,
  next: Roster,
  onTx: (tx: RosterTx) => void = () => {},
): Promise<RosterPlan> {
  const plan = planRosterWrites(ownerName, current, next);
  if (!planIsEmpty(plan)) await writer.apply(ownerName, plan, onTx);
  return plan;
}

/** Renames a Role and the Members assigned to it, in one edit. */
export function renameRole(roster: Roster, from: string, to: string): Roster {
  return {
    roles: roster.roles.map((role) => (role.name === from ? { ...role, name: to } : role)),
    members: roster.members.map((member) => (member.role === from ? { ...member, role: to } : member)),
  };
}

export function addRole(roster: Roster): Roster {
  let name = "new-role";
  for (let i = 2; roster.roles.some((role) => role.name === name); i++) name = `new-role-${i}`;
  return { ...roster, roles: [...roster.roles, { name, tags: [] }] };
}

/** Removes a Role; Members still assigned to it get an empty Role and fail validation until fixed. */
export function removeRole(roster: Roster, name: string): Roster {
  return {
    roles: roster.roles.filter((role) => role.name !== name),
    members: roster.members.map((member) => (member.role === name ? { ...member, role: "" } : member)),
  };
}

export function addMember(roster: Roster, member: Member): Roster {
  return { ...roster, members: [...roster.members, normalizeMember(member)] };
}

export function removeMember(roster: Roster, label: string): Roster {
  return { ...roster, members: roster.members.filter((member) => member.label !== label) };
}

/** `"ops, finance"` → `["ops", "finance"]` for the tag inputs. */
export function parseTags(text: string): string[] {
  return [...new Set(text.split(",").map((tag) => tag.trim()).filter(Boolean))];
}

export function tagsText(tags: string[]): string {
  return tags.join(", ");
}
