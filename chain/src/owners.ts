// What we publish: the root's records and the demo Owner. The demo Owner is made-up data and says so.
import type { OwnerSpec, SiteSpec } from "./records.js";

// Placeholder URLs until the Gateway is deployed.
const BASE = process.env.CONTEXT402_BASE_URL ?? "https://context402.example";

export const site: SiteSpec = {
  agentContext: "Context402: the context layer for x402. Owners publish context; agents pay per query on Hedera and get a public Receipt.",
  endpoints: { web: `${BASE}/`, mcp: `${BASE}/mcp` },
};

/** "0.0.0" until the demo's Hedera testnet accounts exist; set them via env and re-run publish. */
const account = (env: string) => process.env[env] || "0.0.0";

export const demoOwner: OwnerSpec = {
  label: "demo",
  demo: true,
  agentContext: "Demo Owner (made-up company): a sample handbook and ops notes to try Context402 with.",
  endpoints: { web: `${BASE}/owners/demo`, mcp: `${BASE}/mcp?owner=demo` },
  roles: {
    employee: { tags: ["handbook", "ops", "hr"], quota: 100 },
    intern: { tags: ["handbook"], quota: 20 },
  },
  payout: account("DEMO_PAYOUT_ACCOUNT"),
  members: [
    { label: "employee", hederaAccount: account("DEMO_EMPLOYEE_ACCOUNT"), role: "employee" },
    { label: "intern", hederaAccount: account("DEMO_INTERN_ACCOUNT"), role: "intern" },
  ],
};

export const owners: OwnerSpec[] = [demoOwner];
