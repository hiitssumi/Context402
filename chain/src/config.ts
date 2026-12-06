import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Hex } from "viem";

/** The root name is the only ENS name in config; every other name is built from it and the Owner data. */
export const ENS_ROOT = process.env.ENS_ROOT || "context402.eth";
export const SEPOLIA_RPC_URL = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";

/** The wallet that holds the root: `SEPOLIA_PRIVATE_KEY`, else the key file kept outside the repo. */
export function walletKey(): Hex {
  const key = process.env.SEPOLIA_PRIVATE_KEY || readFileSync(process.env.SEPOLIA_KEY_FILE || join(homedir(), ".context402", "sepolia.key"), "utf8");
  const k = key.trim();
  return (k.startsWith("0x") ? k : `0x${k}`) as Hex; // wallets often export without 0x
}
