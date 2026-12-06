// What Context402 publishes in ENS (plan: "ENS records"; ADR-0001, ADR-0009).

/** Text record keys, per kind of name. */
export const KEYS = {
  root: ["agent-context", "agent-endpoint[web]", "agent-endpoint[mcp]"],
  owner: ["agent-context", "agent-endpoint[web]", "agent-endpoint[mcp]", "context402-roles", "context402-members", "context402-payout"],
  member: ["hedera-account", "context402-role"],
} as const;

/** An Owner's Roles: name → readable Slice tags and optional Query Quota. */
export type Roles = Record<string, { tags: string[]; quota?: number }>;

export interface Endpoints {
  web: string;
  mcp: string;
}

/** The records on the root name. */
export interface SiteSpec {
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
export const HEDERA_ACCOUNT = /^\d+\.\d+\.\d+$/;
const DEMO_DESCRIPTION = "Demo data: a made-up Owner for the Context402 demo, not a real organization.";

/** Every name and text record to publish under `root`, root first, each Owner followed by its Members. */
export function planRecords(root: string, site: SiteSpec, owners: OwnerSpec[]): NameRecords[] {
  const out: NameRecords[] = [
    { name: root, texts: { "agent-context": site.agentContext, ...endpointTexts(site.endpoints) } },
  ];
  for (const owner of owners) {
    checkOwner(owner);
    const ownerName = `${owner.label}.${root}`;
    const demo: Record<string, string> = owner.demo ? { description: DEMO_DESCRIPTION } : {};
    out.push({
      name: ownerName,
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
      out.push({ name: `${m.label}.${ownerName}`, texts: { "hedera-account": m.hederaAccount, "context402-role": m.role, ...demo } });
    }
  }
  return out;
}

function endpointTexts(e: Endpoints) {
  return { "agent-endpoint[web]": e.web, "agent-endpoint[mcp]": e.mcp };
}

function checkOwner(owner: OwnerSpec) {
  const fail = (why: string) => {
    throw new Error(`Owner ${owner.label}: ${why}`);
  };
  if (!LABEL.test(owner.label)) fail("label must be lowercase letters, digits and hyphens");
  if (!HEDERA_ACCOUNT.test(owner.payout)) fail(`payout ${owner.payout} is not a Hedera account (0.0.n)`);
  parseRoles(JSON.stringify(owner.roles));
  const seen = new Set<string>();
  for (const m of owner.members) {
    if (!LABEL.test(m.label)) fail(`Member label ${m.label} must be lowercase letters, digits and hyphens`);
    if (seen.has(m.label)) fail(`Member ${m.label} is listed twice`);
    seen.add(m.label);
    if (!HEDERA_ACCOUNT.test(m.hederaAccount)) fail(`Member ${m.label}'s account ${m.hederaAccount} is not a Hedera account`);
    if (!Object.hasOwn(owner.roles, m.role)) fail(`Member ${m.label} has Role ${m.role}, which is not defined`);
  }
}

/** Parses a `context402-roles` record, throwing if it isn't a non-empty Role map. */
export function parseRoles(json: string): Roles {
  const roles: unknown = JSON.parse(json);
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
