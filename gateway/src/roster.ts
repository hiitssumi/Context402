import { isHederaAccount, type EnsResolver, type HederaAccountId, type Slice } from "./adapters/types.js";
import { UpstreamError } from "./errors.js";

/** Members read per Owner: bounds the ENS reads any name can cause. */
const MAX_MEMBERS = 100;

/** A Role as the Owner defines it in `context402-roles`. */
export interface Role {
  name: string;
  tags: string[];
  /** Query Quota: paid queries per Member per UTC day; none = unlimited. */
  quota?: number;
}

/** An Owner's Roles and Members, read from ENS (ADR-0001). */
export interface Roster {
  roles: Map<string, Role>;
  /** Hedera account → Role name. */
  members: Map<HederaAccountId, string>;
  /** Where the Owner is paid (`context402-payout`); null if unset or the `0.0.0` placeholder. */
  payout: HederaAccountId | null;
}

/**
 * Roster reader with a per-Owner cache (60s by default). Anyone can name any Owner, so the cache
 * holds at most `maxOwners` Rosters and drops the oldest.
 */
export function rosterCache(ens: EnsResolver, now: () => number, ttlMs = 60_000, maxOwners = 1000) {
  const cache = new Map<string, { at: number; roster: Promise<Roster> }>();
  return (owner: string): Promise<Roster> => {
    const hit = cache.get(owner);
    if (hit && now() - hit.at < ttlMs) return hit.roster;
    const roster = readRoster(ens, owner).catch((err) => {
      cache.delete(owner);
      throw new UpstreamError("ENS", err);
    });
    cache.delete(owner); // re-insert at the end: oldest first
    cache.set(owner, { at: now(), roster });
    if (cache.size > maxOwners) cache.delete(cache.keys().next().value!);
    return roster;
  };
}

async function readRoster(ens: EnsResolver, owner: string): Promise<Roster> {
  const [rolesJson, memberList, payoutRecord] = await Promise.all([
    ens.getText(owner, "context402-roles"),
    ens.getText(owner, "context402-members"),
    ens.getText(owner, "context402-payout"),
  ]);
  const payout = payoutRecord && isHederaAccount(payoutRecord) && payoutRecord !== "0.0.0" ? payoutRecord : null;
  const roles = parseRoles(rolesJson);
  const labels = (memberList ?? "").split(",").map((l) => l.trim()).filter((l) => /^[a-z0-9-]+$/.test(l)).slice(0, MAX_MEMBERS);
  const entries = await Promise.all(
    labels.map(async (label) => {
      const name = `${label}.${owner}`;
      return Promise.all([ens.getText(name, "hedera-account"), ens.getText(name, "context402-role")]);
    }),
  );
  const members = new Map<HederaAccountId, string>();
  for (const [account, role] of entries) {
    if (account && isHederaAccount(account) && role && roles.has(role)) members.set(account, role);
  }
  return { roles, members, payout };
}

/** Parses `{ "<role>": { "tags": [...] } }`; malformed input yields no Roles (everyone is an Outside Agent). */
function parseRoles(json: string | null): Map<string, Role> {
  const roles = new Map<string, Role>();
  let parsed: unknown;
  try {
    parsed = JSON.parse(json ?? "{}");
  } catch {
    return roles;
  }
  if (typeof parsed !== "object" || parsed === null) return roles;
  for (const [name, def] of Object.entries(parsed)) {
    const { tags, quota } = (def ?? {}) as { tags?: unknown; quota?: unknown };
    if (!Array.isArray(tags) || !tags.every((t) => typeof t === "string")) continue;
    const q = Number(quota); // a whole number ≥ 0, also written as a string ("5")
    const valid = quota !== undefined && quota !== null && quota !== "" && Number.isInteger(q) && q >= 0;
    if (quota !== undefined && !valid) console.warn(`Role ${name}: ignoring invalid quota ${JSON.stringify(quota)} (Role is unlimited)`);
    roles.set(name, valid ? { name, tags, quota: q } : { name, tags });
  }
  return roles;
}

/** The caller's Role on this Roster, or null for an Outside Agent. */
export function roleOf(roster: Roster, account: HederaAccountId | null): Role | null {
  const name = account ? roster.members.get(account) : undefined;
  return name ? (roster.roles.get(name) ?? null) : null;
}

/** Access Check for one Slice: Published, or tagged with a tag the Role allows. */
export function canRead(slice: Slice, role: Role | null): boolean {
  return slice.visibility === "published" || (role !== null && slice.tags.some((t) => role.tags.includes(t)));
}
