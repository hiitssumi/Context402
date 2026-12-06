// The pure part of Owner onboarding: validate the builders' arguments and plan the names
// and records to create (ADR-0018). The chain calls live in scripts/onboard.ts.
import { getAddress, isAddress, type Address } from "viem";
import { ownerName, PLACEHOLDER_ACCOUNT, planRecords, type NameRecords, type OwnerSpec, type Roles, type RootSpec } from "./records.js";

/** Where the name currently is: still free, held by the builders (partial run), or held by the Owner. */
export type NameHolder = "free" | "builder" | "owner" | "other";

export interface OnboardInput {
  /** The root the builders hold, e.g. context402.eth. */
  root: string;
  /** The Owner's label, e.g. acme for acme.context402.eth. */
  label: string;
  /** The Owner wallet that will hold the name and sign later edits. */
  ownerAddress: string;
  /** PUBLIC_BASE_URL, used for the default endpoint records. */
  baseUrl: string;
}

export interface OnboardPlan {
  ownerName: string;
  ownerAddress: Address;
  /** The Owner's default records; null when the name is already the Owner's. */
  records: NameRecords | null;
  /** Create the name and its UserRegistry. */
  create: boolean;
  /** Transfer the name from the builders' wallet to the Owner wallet. */
  transfer: boolean;
  alreadyOnboarded: boolean;
}

const LABEL = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

/** Default Roles for a new Owner: one Role with no tags, edited from the dashboard afterwards. */
export const DEFAULT_ROLES: Roles = { member: { tags: [] } };

export function defaultOwnerSpec(label: string, baseUrl: string): OwnerSpec {
  return {
    label,
    demo: false,
    agentContext: `${label}'s context on Context402.`,
    endpoints: { web: `${baseUrl}/owners/${label}`, mcp: `${baseUrl}/mcp?owner=${label}` },
    roles: DEFAULT_ROLES,
    payout: PLACEHOLDER_ACCOUNT,
    members: [],
  };
}

function rootSpecFor(baseUrl: string): RootSpec {
  return {
    agentContext: "Context402: the context layer for x402. Owners publish context; agents pay per query on Hedera and get a public Receipt.",
    endpoints: { web: `${baseUrl}/`, mcp: `${baseUrl}/mcp` },
  };
}

/** Validates and normalizes the command-line arguments; throws with a usable message. */
export function parseOnboardInput(input: OnboardInput): OnboardInput & { ownerAddress: Address } {
  const label = input.label.trim().toLowerCase();
  if (!LABEL.test(label) || label.length > 63) {
    throw new Error(`Label "${input.label}" must be lowercase letters, digits and hyphens, and at most 63 characters.`);
  }
  if (!isAddress(input.ownerAddress)) throw new Error(`Owner address "${input.ownerAddress}" is not an EVM address.`);
  const baseUrl = input.baseUrl.trim().replace(/\/+$/, "");
  if (!baseUrl) throw new Error("PUBLIC_BASE_URL is empty.");
  if (!input.root.trim()) throw new Error("ENS_ROOT is empty.");
  return { root: input.root.trim().toLowerCase(), label, ownerAddress: getAddress(input.ownerAddress), baseUrl };
}

/** Plans one onboarding. Refuses a name held by any wallet that is not the builders or the Owner. */
export function planOnboard(input: OnboardInput, holder: NameHolder): OnboardPlan {
  const parsed = parseOnboardInput(input);
  const name = ownerName(parsed.root, parsed.label);
  if (holder === "other") throw new Error(`${name} is held by another wallet; refusing to touch it.`);

  if (holder === "owner") {
    return { ownerName: name, ownerAddress: parsed.ownerAddress, records: null, create: false, transfer: false, alreadyOnboarded: true };
  }

  const records = planRecords(parsed.root, rootSpecFor(parsed.baseUrl), [defaultOwnerSpec(parsed.label, parsed.baseUrl)])[1];
  return {
    ownerName: name,
    ownerAddress: parsed.ownerAddress,
    records,
    create: holder === "free",
    transfer: holder === "free" || holder === "builder",
    alreadyOnboarded: false,
  };
}
