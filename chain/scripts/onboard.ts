// Onboards one Owner: creates <label>.<root> with its own UserRegistry, writes the default records,
// grants the Owner wallet the ENS roles it needs, then transfers the name to that wallet (ADR-0018).
// Usage: npm run onboard -- <label> <ownerAddress>   (env: ENS_ROOT, PUBLIC_BASE_URL, SEPOLIA_*)
// Idempotent: a re-run finishes missing steps; a name held by another wallet is refused.
import { eacGrantRootRolesSnippet } from "@ensdomains/ensjs-abi/v2/enhancedAccessControl";
import { permissionedRegistryUnsafeTransferSnippet } from "@ensdomains/ensjs-abi/v2/permissionedRegistry";
import { hasRoles } from "@ensdomains/ensjs/public/v2";
import { getExpiry, getNameRegistryAddress, getOwner, getTokenId } from "@ensdomains/ensjs/public/v2";
import { encodeRoleBitmap, registryRoles as R } from "@ensdomains/ensjs/utils/v2";
import { createSubname, grantResolverRoles, setRecords, setSubregistry } from "@ensdomains/ensjs/wallet/v2";
import { readFileSync, writeFileSync } from "node:fs";
import { formatEther, isAddressEqual, zeroAddress, type Address } from "viem";
import { ENS_ROOT, SEPOLIA_RPC_URL, walletKey } from "../src/config.js";
import { confirmed, contract, deployUserRegistry, EnsTextReader, publicClientFor, walletClientFor } from "../src/ens.js";
import { parseOnboardInput, planOnboard, type NameHolder } from "../src/onboard.js";
import { ownerName, type NameRecords } from "../src/records.js";

const [labelArg, ownerArg, ...extra] = process.argv.slice(2);
if (!labelArg || !ownerArg || extra.length) {
  console.error("Usage: npm run onboard -- <label> <ownerAddress>");
  process.exit(2);
}

const BASE = process.env.PUBLIC_BASE_URL || "https://context402.example";
const STEP = (msg: string) => console.log(`• ${msg}`);
const ETHERSCAN = (hash: string) => `https://sepolia.etherscan.io/tx/${hash}`;

/** Roles the builders keep on each name they create; the Owner receives the same roles on Member names. */
const NAME_ROLES =
  R.ROLE_SET_RESOLVER | R.ROLE_SET_RESOLVER_ADMIN | R.ROLE_SET_SUBREGISTRY | R.ROLE_SET_SUBREGISTRY_ADMIN | R.ROLE_RENEW | R.ROLE_RENEW_ADMIN | R.ROLE_CAN_TRANSFER_ADMIN;

interface Deployments {
  resolver?: Address;
  registries: Record<string, Address>;
}
const DEPLOYMENTS = new URL("../deployments/sepolia.json", import.meta.url);
const deployments: Deployments = { registries: {}, ...JSON.parse(readFileSync(DEPLOYMENTS, "utf8")) };
const save = () => writeFileSync(DEPLOYMENTS, `${JSON.stringify(deployments, null, 2)}\n`);

const pub = publicClientFor(SEPOLIA_RPC_URL);
const wallet = walletClientFor(SEPOLIA_RPC_URL, walletKey());
const me = wallet.account.address;
if (!deployments.resolver) throw new Error("No resolver in deployments/sepolia.json; run `npm run publish:sepolia` first.");
const resolver = deployments.resolver;
const rootLabel = ENS_ROOT.split(".")[0];
const rootRegistry = (await getNameRegistryAddress(pub, { registryAddress: contract("ensRegistry"), label: rootLabel })) as Address;
if (isAddressEqual(rootRegistry, zeroAddress)) throw new Error(`${ENS_ROOT} has no subregistry; run publish first.`);

const rootHolder = await getOwner(pub, { name: ENS_ROOT });
if (!isAddressEqual(rootHolder, me)) throw new Error(`${ENS_ROOT} is not held by this wallet (${me}).`);

const parsed = parseOnboardInput({ root: ENS_ROOT, label: labelArg, ownerAddress: ownerArg, baseUrl: BASE });
const name = ownerName(parsed.root, parsed.label);
const holder = await holderOf(name, parsed.ownerAddress);
const plan = planOnboard(parsed, holder);

if (plan.alreadyOnboarded) {
  STEP(`${name} is already held by ${plan.ownerAddress}; nothing to do.`);
  process.exit(0);
}

STEP(`wallet ${me}: ${formatEther(await pub.getBalance({ address: me }))} Sepolia ETH`);
STEP(`onboarding ${name} for ${plan.ownerAddress} (${holder})`);

// 1. The Owner name's UserRegistry, on chain if it exists, otherwise from the deployments file.
const onChainRegistry = plan.create ? zeroAddress : ((await getNameRegistryAddress(pub, { registryAddress: rootRegistry, label: parsed.label })) as Address);
let ownerRegistry = isAddressEqual(onChainRegistry, zeroAddress) ? deployments.registries[name] : onChainRegistry;
if (!ownerRegistry) {
  ownerRegistry = await deployUserRegistry(pub, wallet);
  deployments.registries[name] = ownerRegistry;
  save();
  STEP(`deployed UserRegistry for ${name}: ${ownerRegistry}`);
}

// 2. Create the name under the root, or attach the registry when a partial run left the name without one.
if (plan.create) {
  const hash = await createSubname(wallet, {
    registryAddress: rootRegistry,
    label: parsed.label,
    owner: me,
    subregistryAddress: ownerRegistry,
    resolverAddress: resolver,
    roleBitmap: NAME_ROLES,
    expires: await getExpiry(pub, { name: ENS_ROOT }),
  });
  await confirmed(pub, hash);
  STEP(`created ${name}: ${ETHERSCAN(hash)}`);
} else if (!isAddressEqual(onChainRegistry, ownerRegistry)) {
  const hash = await setSubregistry(wallet, { registryAddress: rootRegistry, label: parsed.label, subregistryAddress: ownerRegistry });
  await confirmed(pub, hash);
  STEP(`set the UserRegistry for ${name}: ${ETHERSCAN(hash)}`);
}

// 3. Default records, only the ones that differ from what ENS already has.
const reader = new EnsTextReader(pub);
async function writeRecords(records: NameRecords) {
  const current = await reader.getTexts(records.name, Object.keys(records.texts));
  const changed = Object.entries(records.texts)
    .filter(([key, value]) => current[key] !== value)
    .map(([key, value]) => ({ key, value }));
  if (!changed.length) {
    STEP(`${records.name}: records already set`);
    return;
  }
  const hash = await setRecords(wallet, { name: records.name, resolverAddress: resolver, texts: changed });
  await confirmed(pub, hash);
  STEP(`set ${changed.length} record(s) on ${records.name}: ${ETHERSCAN(hash)}`);
}
if (plan.records) await writeRecords(plan.records);

// 4. The Owner wallet needs setText on the shared resolver, and registrar on the root of its own
//    UserRegistry to create Member subnames. Grant them before the transfer, while the builders
//    still hold the name.
if (!(await hasRoles(pub, { resolverAddress: resolver, roles: ["ROLE_SET_TEXT"], account: plan.ownerAddress }))) {
  const hash = await grantResolverRoles(wallet, { resolverAddress: resolver, targetAccount: plan.ownerAddress, scope: "root", roles: ["ROLE_SET_TEXT"] });
  await confirmed(pub, hash);
  STEP(`granted ROLE_SET_TEXT on the resolver: ${ETHERSCAN(hash)}`);
}
if (!(await hasRoles(pub, { registryAddress: ownerRegistry, roles: ["ROLE_REGISTRAR"], account: plan.ownerAddress }))) {
  const hash = await wallet.writeContract({
    address: ownerRegistry,
    abi: eacGrantRootRolesSnippet,
    functionName: "grantRootRoles",
    args: [encodeRoleBitmap(["ROLE_REGISTRAR"]), plan.ownerAddress],
  });
  await confirmed(pub, hash);
  STEP(`granted ROLE_REGISTRAR on ${name}'s UserRegistry: ${ETHERSCAN(hash)}`);
}

// 5. Transfer the name token (ERC1155 in the root UserRegistry) to the Owner wallet.
if (plan.transfer) {
  const now = await getOwner(pub, { name });
  if (isAddressEqual(now, plan.ownerAddress)) {
    STEP(`${name} is already held by the Owner`);
  } else if (!isAddressEqual(now, me)) {
    throw new Error(`${name} moved to another wallet during onboarding; refusing to transfer.`);
  } else {
    // Role grants above regenerated the token, so read its current ERC1155 id (not the canonical id).
    // The root registry is not emancipated (the builders keep root roles), so safeTransferFrom would
    // revert; unsafeTransfer is the documented transfer for an operator-held registry.
    const tokenId = await getTokenId(pub, { registryAddress: rootRegistry, label: parsed.label });
    const hash = await wallet.writeContract({
      address: rootRegistry,
      abi: permissionedRegistryUnsafeTransferSnippet,
      functionName: "unsafeTransfer",
      args: [plan.ownerAddress, tokenId, "0x"],
    });
    await confirmed(pub, hash);
    STEP(`transferred ${name} to ${plan.ownerAddress}: ${ETHERSCAN(hash)}`);
  }
}

STEP(`done: ${plan.ownerAddress} can now edit ${name} and create Member names from the dashboard.`);

async function holderOf(name: string, ownerAddress: Address): Promise<NameHolder> {
  const holder = await getOwner(pub, { name });
  if (isAddressEqual(holder, zeroAddress)) return "free";
  if (isAddressEqual(holder, me)) return "builder";
  if (isAddressEqual(holder, ownerAddress)) return "owner";
  return "other";
}
