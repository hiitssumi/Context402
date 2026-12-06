import { normalize } from "viem/ens";

/** The MCP server's configuration, entirely from the environment (no secrets are written anywhere). */
export interface Config {
  owner: string;
  account: string;
  privateKeyDer: string;
  sepoliaRpcUrl?: string;
  mirrorUrl: string;
  maxQuoteTinybars: bigint;
  hashscanNetwork: string;
  gatewayUrl?: string;
}

export const DEFAULT_MIRROR_URL = "https://testnet.mirrornode.hedera.com/api/v1";
export const DEFAULT_MAX_QUOTE_HBAR = "1";
export const DEFAULT_HASHSCAN_NETWORK = "testnet";

/** HashScan's transaction page for a network (`testnet`, `mainnet`, …). */
export const hashscanTransactionUrl = (network: string) => `https://hashscan.io/${network}/transaction`;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    owner: normalize(required(env, "CONTEXT402_OWNER")),
    account: required(env, "HEDERA_ACCOUNT_ID"),
    privateKeyDer: required(env, "HEDERA_PRIVATE_KEY"),
    sepoliaRpcUrl: env.SEPOLIA_RPC_URL || undefined,
    mirrorUrl: env.MIRROR_NODE_URL || DEFAULT_MIRROR_URL,
    maxQuoteTinybars: hbarToTinybars(env.MAX_QUOTE_HBAR || DEFAULT_MAX_QUOTE_HBAR),
    hashscanNetwork: hashscanNetwork(env.HASHSCAN_NETWORK),
    gatewayUrl: env.GATEWAY_URL || undefined,
  };
}

function hashscanNetwork(value: string | undefined): string {
  const network = (value || DEFAULT_HASHSCAN_NETWORK).trim();
  if (!/^[a-z0-9-]+$/.test(network)) throw new Error(`HASHSCAN_NETWORK must be a HashScan network name (testnet, mainnet, previewnet), got ${value}`);
  return network;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`missing env ${name}`);
  return value;
}

/** `1`, `0.5`, `1.25` HBAR → tinybars, exactly (1 ℏ = 100,000,000 tinybars). */
export function hbarToTinybars(hbar: string): bigint {
  const match = /^(\d+)(?:\.(\d{1,8}))?$/.exec(hbar.trim());
  if (!match) throw new Error(`MAX_QUOTE_HBAR must be a positive HBAR amount with at most 8 decimals, got ${hbar}`);
  const tinybars = BigInt(match[1]) * 100_000_000n + BigInt((match[2] ?? "").padEnd(8, "0"));
  if (tinybars <= 0n) throw new Error(`MAX_QUOTE_HBAR must be greater than 0, got ${hbar}`);
  return tinybars;
}
