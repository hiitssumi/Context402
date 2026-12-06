import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import type { EnsTextLookup } from "./discovery.js";

/** Reads ENS text records on Sepolia (Owner names live there, ADR-0009). */
export function sepoliaEnsText(rpcUrl?: string): EnsTextLookup {
  const client = createPublicClient({ chain: sepolia, transport: http(rpcUrl) });
  return (name, key) => client.getEnsText({ name, key });
}
