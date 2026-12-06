// Real EnsResolver: ENSv2 on Sepolia via viem (Universal Resolver from viem's sepolia config).
import { createPublicClient, http, parseAbi, toHex, zeroAddress } from "viem";
import { sepolia } from "viem/chains";
import { packetToBytes } from "viem/ens";
import type { EnsResolver } from "./types.js";

/** ENSv2 UniversalHelper on Sepolia (docs.ens.domains/learn/deployments). */
const UNIVERSAL_HELPER = "0xd453e5bdb62cc3bea84341b1e306319c8ffd7dfe";
const helperAbi = parseAbi(["function findExactOwner(bytes name) view returns (address)"]);

export class SepoliaEnsResolver implements EnsResolver {
  private client;

  constructor(rpcUrl: string) {
    this.client = createPublicClient({ chain: sepolia, transport: http(rpcUrl, { timeout: 10_000 }) });
  }

  async getText(name: string, key: string) {
    return (await this.client.getEnsText({ name, key })) || null;
  }

  async getOwnerAddress(name: string) {
    const owner = await this.client.readContract({
      address: UNIVERSAL_HELPER,
      abi: helperAbi,
      functionName: "findExactOwner",
      args: [toHex(packetToBytes(name))],
    });
    return owner === zeroAddress ? null : owner;
  }
}
