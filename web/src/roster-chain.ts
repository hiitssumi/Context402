// ENSv2 reads and Owner-signed writes for the dashboard (ADR-0009, ADR-0018).
// The injected wallet signs every transaction; no key or secret reaches this code.
import { addEnsContracts } from "@ensdomains/ensjs";
import { getResolver } from "@ensdomains/ensjs/public";
import { getExpiry, getNameRegistryAddress, getOwner } from "@ensdomains/ensjs/public/v2";
import { registryRoles as R } from "@ensdomains/ensjs/utils/v2";
import { createSubname, setRecords } from "@ensdomains/ensjs/wallet/v2";
import {
  createPublicClient,
  createWalletClient,
  custom,
  isAddressEqual,
  zeroAddress,
  type Address,
  type EIP1193Provider,
  type Hash,
} from "viem";
import { sepolia } from "viem/chains";
import { getChainContractAddress } from "viem/utils";
import { ENS_ROOT } from "./config.js";
import {
  memberName,
  parseMembersRecord,
  parseRosterSnapshot,
  type CurrentRoster,
  type RosterPlan,
  type RosterTx,
  type RosterWriter,
} from "./roster.js";

const ensChain = addEnsContracts(sepolia);

const contract = (name: keyof typeof ensChain.contracts): Address => getChainContractAddress({ chain: ensChain, contract: name });

/** Roles the Owner keeps on each Member name it creates, as publish.ts does for names it owns. */
const MEMBER_ROLES =
  R.ROLE_SET_RESOLVER | R.ROLE_SET_RESOLVER_ADMIN | R.ROLE_SET_SUBREGISTRY | R.ROLE_SET_SUBREGISTRY_ADMIN | R.ROLE_RENEW | R.ROLE_RENEW_ADMIN | R.ROLE_CAN_TRANSFER_ADMIN;

export function ensClients(provider: EIP1193Provider, address: Address) {
  const transport = custom(provider);
  return {
    publicClient: createPublicClient({ chain: ensChain, transport }),
    walletClient: createWalletClient({ chain: ensChain, transport, account: address }),
  };
}

const text = async (client: ReturnType<typeof ensClients>["publicClient"], name: string, key: string) => {
  try {
    return (await client.getEnsText({ name, key })) || null;
  } catch {
    return null;
  }
};

/** Reads `context402-roles`, `context402-members` and each Member name's records (ADR-0001). */
export async function readRoster(provider: EIP1193Provider, ownerName: string): Promise<CurrentRoster> {
  const { publicClient } = ensClients(provider, zeroAddress);
  const [rolesJson, membersList] = await Promise.all([
    text(publicClient, ownerName, "context402-roles"),
    text(publicClient, ownerName, "context402-members"),
  ]);

  const labels = parseMembersRecord(membersList);
  const memberTexts: Record<string, { hederaAccount: string | null; role: string | null }> = {};
  await Promise.all(
    labels.map(async (label) => {
      const name = memberName(ownerName, label);
      memberTexts[label] = {
        hederaAccount: await text(publicClient, name, "hedera-account"),
        role: await text(publicClient, name, "context402-role"),
      };
    }),
  );

  return parseRosterSnapshot(rolesJson, membersList, memberTexts);
}

/** The address that holds `name` (zero address if unowned). */
export async function ownerOf(provider: EIP1193Provider, name: string): Promise<Address> {
  const { publicClient } = ensClients(provider, zeroAddress);
  return (await getOwner(publicClient, { name })) as Address;
}

/** Whether the connected wallet holds `name`; a read failure is thrown so callers can stay quiet. */
export async function walletHoldsName(provider: EIP1193Provider, name: string, address: Address): Promise<boolean> {
  return isAddressEqual(await ownerOf(provider, name), address);
}

const ownerLabelOf = (ownerName: string): string => {
  const suffix = `.${ENS_ROOT}`;
  if (!ownerName.endsWith(suffix)) throw new Error(`Owner name must end in ${suffix}.`);
  const label = ownerName.slice(0, -suffix.length);
  if (!label || label.includes(".")) throw new Error(`${ownerName} is not an Owner name under ${ENS_ROOT}.`);
  return label;
};

/** Resolves the Owner name's registry and the shared resolver from the chain. */
async function nameContracts(publicClient: ReturnType<typeof ensClients>["publicClient"], ownerName: string) {
  const rootLabel = ENS_ROOT.split(".")[0];
  const rootRegistry = (await getNameRegistryAddress(publicClient, { registryAddress: contract("ensRegistry"), label: rootLabel })) as Address;
  if (isAddressEqual(rootRegistry, zeroAddress)) throw new Error(`${ENS_ROOT} has no subregistry.`);

  const ownerRegistry = (await getNameRegistryAddress(publicClient, { registryAddress: rootRegistry, label: ownerLabelOf(ownerName) })) as Address;
  const resolver = await getResolver(publicClient, { name: ownerName });
  if (!resolver) throw new Error(`${ownerName} has no resolver.`);
  return { rootRegistry, ownerRegistry, resolver: resolver as Address };
}

/**
 * Writes a plan with the connected Owner wallet: missing Member names first, then their
 * changed records, then the Owner's own records last (so a failure never lists a Member
 * whose name was not created). Every transaction is reported pending, then confirmed.
 */
export async function applyRosterPlan(
  provider: EIP1193Provider,
  address: Address,
  ownerName: string,
  plan: RosterPlan,
  onTx: (tx: RosterTx) => void,
): Promise<void> {
  const { publicClient, walletClient } = ensClients(provider, address);

  const holder = await getOwner(publicClient, { name: ownerName });
  if (!isAddressEqual(holder, address)) throw new Error(`This wallet does not hold ${ownerName}.`);

  const { rootRegistry, ownerRegistry, resolver } = await nameContracts(publicClient, ownerName);
  const send = async (label: string, write: () => Promise<Hash>) => {
    const hash = await write();
    onTx({ hash, label, status: "pending" });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`${label} reverted (${hash}).`);
    onTx({ hash, label, status: "confirmed" });
  };

  const missing = plan.memberChanges.filter((change) => change.create);
  if (missing.length) {
    if (isAddressEqual(ownerRegistry, zeroAddress)) throw new Error(`${ownerName} has no subregistry for Member names.`);
    const expires = await getExpiry(publicClient, { name: ownerName, registryAddress: rootRegistry });
    for (const change of missing) {
      const name = memberName(ownerName, change.label);
      const existing = await getOwner(publicClient, { name });
      if (!isAddressEqual(existing, zeroAddress)) {
        if (!isAddressEqual(existing, address)) throw new Error(`${name} is held by another wallet.`);
        continue; // already exists but was not listed: write its records below
      }
      await send(`create ${name}`, () =>
        createSubname(walletClient, {
          registryAddress: ownerRegistry,
          label: change.label,
          owner: address,
          subregistryAddress: zeroAddress,
          resolverAddress: resolver,
          roleBitmap: MEMBER_ROLES,
          expires,
        }),
      );
    }
  }

  for (const change of plan.memberChanges) {
    if (!change.texts.length) continue;
    await send(`records for ${change.name}`, () =>
      setRecords(walletClient, { name: change.name, resolverAddress: resolver, texts: change.texts }),
    );
  }

  if (plan.ownerWrites.length) {
    await send(`records for ${ownerName}`, () =>
      setRecords(walletClient, { name: ownerName, resolverAddress: resolver, texts: plan.ownerWrites }),
    );
  }
}

/** The app's writer: signs every ENS transaction with the connected Owner wallet. */
export function rosterWriter(provider: EIP1193Provider, address: Address): RosterWriter {
  return { apply: (ownerName, plan, onTx) => applyRosterPlan(provider, address, ownerName, plan, onTx) };
}

export const etherscanTx = (hash: string) => `https://sepolia.etherscan.io/tx/${hash}`;
