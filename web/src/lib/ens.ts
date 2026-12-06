// ENS on Sepolia from the browser: read an Owner's Roster, and write Roster edits signed by the Owner wallet (ADR-0011).
import { addEnsContracts } from "@ensdomains/ensjs";
import { getRecords, getResolver } from "@ensdomains/ensjs/public";
import { getExpiry, getNameRegistryAddress, getOwner } from "@ensdomains/ensjs/public/v2";
import { registryRoles as R } from "@ensdomains/ensjs/utils/v2";
import { createSubname, deleteSubname, setRecords } from "@ensdomains/ensjs/wallet/v2";
import { createPublicClient, createWalletClient, custom, http, isAddressEqual, zeroAddress, type Account, type Address, type EIP1193Provider, type Hash, type Transport, type WalletClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { getChainContractAddress } from "viem/utils";
import { memberName, parseRoles } from "../../../chain/src/records";
import type { RosterOp, RosterState } from "./roster";

const chain = addEnsContracts(sepolia);
const rpc = http(import.meta.env.VITE_SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com");
const publicClient = createPublicClient({ chain, transport: rpc, batch: { multicall: true } });

/** Roles the Owner keeps on each Member name it creates: like chain's NAME_ROLES minus subregistry roles, since a Member name has no children. */
const MEMBER_NAME_ROLES = R.ROLE_SET_RESOLVER | R.ROLE_SET_RESOLVER_ADMIN | R.ROLE_RENEW | R.ROLE_CAN_TRANSFER_ADMIN;

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

/**
 * The Owner's wallet on Sepolia: the browser wallet (window.ethereum). In development only, a test key
 * from VITE_DEV_WALLET_KEY stands in (on localhost), so the dashboard can be exercised without a browser
 * extension. Vite inlines VITE_ variables: only ever put a throwaway test key there.
 */
export type OwnerWallet = WalletClient<Transport, typeof chain, Account>;

export async function connectWallet(): Promise<OwnerWallet> {
  const devKey = import.meta.env.DEV && location.hostname === "localhost" ? (import.meta.env.VITE_DEV_WALLET_KEY as `0x${string}` | undefined) : undefined;
  if (devKey) return createWalletClient({ chain, transport: rpc, account: privateKeyToAccount(devKey) });
  const provider = window.ethereum;
  if (!provider) throw new Error("No browser wallet found. Install one (e.g. MetaMask) and reload.");
  const [address] = (await provider.request({ method: "eth_requestAccounts" })) as Address[];
  await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: `0x${sepolia.id.toString(16)}` }] });
  // Another account or chain means another Owner: start over rather than sign with a stale one.
  provider.on?.("accountsChanged", () => location.reload());
  provider.on?.("chainChanged", () => location.reload());
  return createWalletClient({ chain, transport: custom(provider), account: address });
}

/** The wallet holding `name`, or null if nobody does. */
export async function holderOf(name: string): Promise<Address | null> {
  const holder = await getOwner(publicClient, { name });
  return isAddressEqual(holder, zeroAddress) ? null : holder;
}

/**
 * The Owner's Roles and Members as published in ENS. A Roles record that doesn't parse reads as no Roles,
 * with `rolesProblem` saying why, so the editor can still repair it.
 */
export async function readRoster(ownerName: string): Promise<RosterState & { rolesProblem?: string }> {
  const owner = await texts(ownerName, ["context402-roles", "context402-members"]);
  let roles: RosterState["roles"] = {};
  let rolesProblem: string | undefined;
  try {
    if (owner["context402-roles"]) roles = parseRoles(owner["context402-roles"]);
  } catch (e) {
    rolesProblem = `The published Roles record is invalid (${(e as Error).message}); the Gateway treats it as no Roles. Define your Roles again and save.`;
  }
  const labels = (owner["context402-members"] ?? "").split(",").filter(Boolean);
  const members = await Promise.all(
    labels.map(async (label) => {
      const m = await texts(memberName(ownerName, label), ["hedera-account", "context402-role"]);
      return { label, hederaAccount: m["hedera-account"] ?? "", role: m["context402-role"] ?? "" };
    }),
  );
  return { roles, members, rolesProblem };
}

async function texts(name: string, keys: string[]): Promise<Record<string, string | undefined>> {
  const records = await getRecords(publicClient, { name, texts: keys });
  return Object.fromEntries(records.texts.map(({ key, value }) => [key, value || undefined]));
}

/** Where `ownerName`'s records and children live: its resolver and its UserRegistry. */
export async function ownerContracts(ownerName: string) {
  const [ownerLabel, rootLabel] = ownerName.split(".");
  const rootRegistry = await getNameRegistryAddress(publicClient, { registryAddress: getChainContractAddress({ chain, contract: "ensRegistry" }), label: rootLabel });
  const [registry, resolver, expiry] = await Promise.all([
    getNameRegistryAddress(publicClient, { registryAddress: rootRegistry, label: ownerLabel }),
    getResolver(publicClient, { name: ownerName }),
    // getExpiry reads the first label from the registry it is given (default: the .eth registry), so name the root's.
    getExpiry(publicClient, { name: ownerName, registryAddress: rootRegistry }),
  ]);
  if (isAddressEqual(registry, zeroAddress) || !resolver) throw new Error(`${ownerName} has no resolver or registry; it needs onboarding`);
  return { registry, resolver, expiry };
}

/** Sends one Roster edit, signed by the Owner wallet, and waits for it to land. */
export async function sendRosterOp(wallet: OwnerWallet, op: RosterOp, where: { registry: Address; resolver: Address; expiry: bigint }) {
  let hash: Hash;
  if (op.kind === "create") {
    hash = await createSubname(wallet, {
      registryAddress: where.registry,
      label: op.label,
      owner: wallet.account.address,
      subregistryAddress: zeroAddress,
      resolverAddress: where.resolver,
      roleBitmap: MEMBER_NAME_ROLES,
      expires: where.expiry,
    });
  } else if (op.kind === "delete") {
    hash = await deleteSubname(wallet, { registryAddress: where.registry, label: op.label });
  } else {
    const texts = Object.entries(op.texts).map(([key, value]) => ({ key, value }));
    hash = await setRecords(wallet, { name: op.name, resolverAddress: where.resolver, texts });
  }
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`transaction ${hash} reverted`);
  return hash;
}
