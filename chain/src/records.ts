// What Context402 publishes in ENS (plan: "ENS records"; ADR-0001, ADR-0009).

const ROOT_KEYS = ["agent-context", "agent-endpoint[web]", "agent-endpoint[mcp]"] as const;
/** Text record keys, per kind of name. */
export const KEYS = {
  root: ROOT_KEYS,
  owner: [...ROOT_KEYS, "context402-roles", "context402-members", "context402-payout"],
  member: ["hedera-account", "context402-role"],
} as const;

/** An Owner's Roles: name → readable Slice tags and optional Query Quota. */
export type Roles = Record<string, { tags: string[]; quota?: number }>;

export interface Endpoints {
  web: string;
  mcp: string;
}

/** The records on the root name, describing Context402 itself. */
export interface RootSpec {
  agentContext: string;
  endpoints: Endpoints;
}

export interface MemberSpec {
  label: string;
  hederaAccount: string;
  role: string;
}

export interface OwnerSpec {
  label: string;
  /** Made-up Owner for the demo: its names say so in a `description` record. */
  demo: boolean;
  agentContext: string;
  endpoints: Endpoints;
  roles: Roles;
  /** Hedera account the Owner is paid to. */
  payout: string;
  members: MemberSpec[];
}

export interface NameRecords {
  name: string;
  texts: Record<string, string>;
}

const LABEL = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
export const isLabel = (s: string) => LABEL.test(s);
const HEDERA_ACCOUNT = /^\d+\.\d+\.\d+$/;
/** Stands in for a Hedera account that doesn't exist yet; read-back lists where it is still published. */
export const PLACEHOLDER_ACCOUNT = "0.0.0";

export const isHederaAccount = (s: string) => HEDERA_ACCOUNT.test(s);
export const ownerName = (root: string, ownerLabel: string) => `${ownerLabel}.${root}`;
export const memberName = (owner: string, memberLabel: string) => `${memberLabel}.${owner}`;
const DEMO_DESCRIPTION = "Demo data: a made-up Owner for the Context402 demo, not a real organization.";

/** Every name and text record to publish under `root`, root first, each Owner followed by its Members. */
export function planRecords(root: string, rootSpec: RootSpec, owners: OwnerSpec[]): NameRecords[] {
  const out: NameRecords[] = [
    { name: root, texts: { "agent-context": rootSpec.agentContext, ...endpointTexts(rootSpec.endpoints) } },
  ];
  for (const owner of owners) {
    checkOwner(owner);
    const owned = ownerName(root, owner.label);
    const demo: Record<string, string> = owner.demo ? { description: DEMO_DESCRIPTION } : {};
    out.push({
      name: owned,
      texts: {
        "agent-context": owner.agentContext,
        ...endpointTexts(owner.endpoints),
        "context402-roles": JSON.stringify(owner.roles),
        "context402-members": owner.members.map((m) => m.label).join(","),
        "context402-payout": owner.payout,
        ...demo,
      },
    });
    for (const m of owner.members) {
      out.push({ name: memberName(owned, m.label), texts: { "hedera-account": m.hederaAccount, "context402-role": m.role, ...demo } });
    }
  }
  return out;
}

function endpointTexts(e: Endpoints) {
  return { "agent-endpoint[web]": e.web, "agent-endpoint[mcp]": e.mcp };
}

function checkOwner(owner: OwnerSpec) {
  const problems = [
    ...(LABEL.test(owner.label) ? [] : ["label must be lowercase letters, digits and hyphens"]),
    ...(isHederaAccount(owner.payout) ? [] : [`payout ${owner.payout} is not a Hedera account (0.0.n)`]),
    ...rosterProblems(owner.roles, owner.members),
  ];
  if (problems.length) throw new Error(`Owner ${owner.label}: ${problems.join("; ")}`);
}

/** Everything wrong with a set of Roles and Members, in words an editor can show. */
export function rosterProblems(roles: Roles, members: MemberSpec[]): string[] {
  const problems: string[] = Object.keys(roles).length ? [] : ["define at least one Role"];
  for (const [name, role] of Object.entries(roles)) {
    if (!name.trim()) problems.push("a Role needs a name");
    else if (role.quota !== undefined && !(Number.isInteger(role.quota) && role.quota >= 0)) problems.push(`Role "${name}": quota must be a whole number ≥ 0`);
  }
  const seen = new Set<string>();
  for (const m of members) {
    if (!LABEL.test(m.label)) problems.push(`Member "${m.label}": name must be lowercase letters, digits and hyphens`);
    if (!isHederaAccount(m.hederaAccount)) problems.push(`Member "${m.label}": "${m.hederaAccount}" is not a Hedera account (0.0.n)`);
    if (seen.has(m.label)) problems.push(`Member "${m.label}" is listed twice`);
    seen.add(m.label);
    if (!Object.hasOwn(roles, m.role)) problems.push(`Member "${m.label}": Role "${m.role}" does not exist`);
  }
  return problems;
}

/** Parses a `context402-roles` record, throwing if it isn't a non-empty Role map. */
export function parseRoles(json: string): Roles {
  return checkRoles(JSON.parse(json));
}

function checkRoles(roles: unknown): Roles {
  if (!roles || typeof roles !== "object" || Array.isArray(roles) || Object.keys(roles).length === 0) {
    throw new Error("Roles must be a non-empty JSON object");
  }
  for (const [name, role] of Object.entries(roles)) {
    const { tags, quota } = (role ?? {}) as { tags?: unknown; quota?: unknown };
    if (!Array.isArray(tags) || !tags.every((t) => typeof t === "string")) throw new Error(`Role ${name}: tags must be a list of strings`);
    if (quota !== undefined && !(Number.isInteger(quota) && (quota as number) >= 0)) throw new Error(`Role ${name}: quota must be a whole number ≥ 0`);
  }
  return roles as Roles;
}
