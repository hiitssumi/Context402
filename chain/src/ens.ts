// ensjs v2 glue for Sepolia: a text reader and the writes publish needs (ADR-0009).
import { addEnsContracts } from "@ensdomains/ensjs";
import { permissionedResolverInitializeSnippet } from "@ensdomains/ensjs-abi/v2/permissionedResolver";
import { proxyDeployedEventSnippet } from "@ensdomains/ensjs-abi/v2/verifiableFactory";
import { getRecords } from "@ensdomains/ensjs/public";
import { isNullUniversalResolverError } from "@ensdomains/ensjs/utils";
import { registryRoles as R, RESOLVER_ALL_ROLES } from "@ensdomains/ensjs/utils/v2";
import { deploySubregistry, deployVerifiableProxy } from "@ensdomains/ensjs/wallet/v2";
import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  http,
  parseEventLogs,
  type Address,
  type Hash,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { getChainContractAddress } from "viem/utils";
import type { TextReader } from "./read-back.js";

const chain = addEnsContracts(sepolia);
export const contract = (name: keyof typeof chain.contracts): Address => getChainContractAddress({ chain, contract: name });

export function publicClientFor(rpcUrl: string) {
  return createPublicClient({ chain, transport: http(rpcUrl) });
}
export type PublicEnsClient = ReturnType<typeof publicClientFor>;

export function walletClientFor(rpcUrl: string, key: Hex) {
  return createWalletClient({ chain, transport: http(rpcUrl), account: privateKeyToAccount(key) });
}
type WalletEnsClient = ReturnType<typeof walletClientFor>;

/** Roles the holder of a subname gets: point it at a resolver/subregistry, renew, transfer. */
export const NAME_ROLES =
  R.ROLE_SET_RESOLVER | R.ROLE_SET_RESOLVER_ADMIN | R.ROLE_SET_SUBREGISTRY | R.ROLE_SET_SUBREGISTRY_ADMIN | R.ROLE_RENEW | R.ROLE_RENEW_ADMIN | R.ROLE_CAN_TRANSFER_ADMIN;

/** Reads text records through the Universal Resolver; a name with no resolver reads as all unset. */
export class EnsTextReader implements TextReader {
  constructor(private client: PublicEnsClient) {}

  async getTexts(name: string, keys: readonly string[]) {
    const out: Record<string, string | null> = Object.fromEntries(keys.map((k) => [k, null]));
    const records = await getRecords(this.client, { name, texts: [...keys] }).catch((e) => {
      if (isNullUniversalResolverError(e)) return null;
      throw e;
    });
    for (const { key, value } of records?.texts ?? []) out[key] = value || null;
    return out;
  }
}

/** Waits for a sent transaction; throws if it reverted. */
export async function confirmed(pub: PublicEnsClient, hash: Hash) {
  const receipt = await pub.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`transaction ${hash} reverted`);
  return receipt;
}

/** Address of the proxy a VerifiableFactory deploy created. */
async function deployedProxy(pub: PublicEnsClient, hash: Hash): Promise<Address> {
  const receipt = await confirmed(pub, hash);
  const [event] = parseEventLogs({ abi: proxyDeployedEventSnippet, logs: receipt.logs, eventName: "ProxyDeployed" });
  if (!event) throw new Error(`no ProxyDeployed event in ${hash}`);
  return event.args.proxyAddress;
}

/** A PermissionedResolver proxy where `admin` (default: the wallet) holds every role on every name. */
export async function deployResolver(pub: PublicEnsClient, wallet: WalletEnsClient, admin: Address = wallet.account.address): Promise<Address> {
  const callData = encodeFunctionData({
    abi: permissionedResolverInitializeSnippet,
    functionName: "initialize",
    args: [[{ account: admin, roleBitmap: RESOLVER_ALL_ROLES }], []],
  });
  const hash = await deployVerifiableProxy(wallet, {
    factoryAddress: contract("ensVerifiableFactory"),
    implAddress: contract("ensPermissionedResolverImpl"),
    callData,
  });
  return deployedProxy(pub, hash);
}

/** A UserRegistry proxy administered by `admin` (default: the wallet), to hold one name's children. */
export async function deployUserRegistry(pub: PublicEnsClient, wallet: WalletEnsClient, admin: Address = wallet.account.address): Promise<Address> {
  const hash = await deploySubregistry(wallet, {
    factoryAddress: contract("ensVerifiableFactory"),
    implAddress: contract("ensUserRegistryImpl"),
    adminAddress: admin,
  });
  return deployedProxy(pub, hash);
}
