import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import type { EnsTextLookup } from "./discovery.js";

/** ENS lookups are bounded so a hung RPC cannot stall the MCP server at startup. */
export const ENS_TIMEOUT_MS = 15_000;

/** Reads ENS text records on Sepolia (Owner names live there, ADR-0009). */
export function sepoliaEnsText(rpcUrl?: string): EnsTextLookup {
  const client = createPublicClient({ chain: sepolia, transport: http(rpcUrl, { timeout: ENS_TIMEOUT_MS }) });
  return (name, key) => client.getEnsText({ name, key });
}
