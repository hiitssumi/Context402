// Registers the root on Sepolia ENSv2 and publishes the root, Owner and Member records (ADR-0009).
// Re-runnable: each step checks the chain (or deployments/sepolia.json) and skips what is done.
import { getAvailable, getRegisterPrice } from "@ensdomains/ensjs/public";
import { getExpiry, getNameRegistryAddress, getOwner } from "@ensdomains/ensjs/public/v2";
import { getNameType, randomSecret } from "@ensdomains/ensjs/utils";
import { registryRoles as R } from "@ensdomains/ensjs/utils/v2";
import { commitName, registerName } from "@ensdomains/ensjs/wallet";
import { createSubname, setRecords } from "@ensdomains/ensjs/wallet/v2";
import { readFileSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { erc20Abi, formatEther, formatUnits, isAddressEqual, parseAbi, zeroAddress, type Address } from "viem";
import { ENS_ROOT, SEPOLIA_RPC_URL, walletKey } from "../src/config.js";
import { confirmed, contract, deployResolver, deployUserRegistry, EnsTextReader, publicClientFor, walletClientFor } from "../src/ens.js";
import { owners, rootSpec } from "../src/owners.js";
import { formatReadBack, readBack } from "../src/read-back.js";
import { memberName, ownerName, planRecords, type NameRecords } from "../src/records.js";

const DURATION = 365 * 24 * 60 * 60; // one year
const TEST_USDC_MINT = parseAbi(["function mint(address to, uint256 amount)"]);
/** Roles the wallet keeps on each subname it creates. */
const NAME_ROLES =
  R.ROLE_SET_RESOLVER | R.ROLE_SET_RESOLVER_ADMIN | R.ROLE_SET_SUBREGISTRY | R.ROLE_SET_SUBREGISTRY_ADMIN | R.ROLE_RENEW | R.ROLE_RENEW_ADMIN | R.ROLE_CAN_TRANSFER_ADMIN;

/** Proxies we deployed, kept so a re-run doesn't deploy them again. Public data. */
interface Deployments {
  resolver?: Address;
  /** Name → the UserRegistry holding its children. */
  registries: Record<string, Address>;
}
const DEPLOYMENTS = new URL("../deployments/sepolia.json", import.meta.url);
const deployments: Deployments = { registries: {}, ...JSON.parse(readFileSync(DEPLOYMENTS, "utf8")) };
const save = () => writeFileSync(DEPLOYMENTS, `${JSON.stringify(deployments, null, 2)}\n`);

if (getNameType(ENS_ROOT) !== "eth-2ld") throw new Error(`ENS_ROOT must be a second-level .eth name, got ${ENS_ROOT}`);
const rootLabel = ENS_ROOT.split(".")[0];

const plan = planRecords(ENS_ROOT, rootSpec, owners); // validates the Owner data before any transaction
const pub = publicClientFor(SEPOLIA_RPC_URL);
const wallet = walletClientFor(SEPOLIA_RPC_URL, walletKey());
const me = wallet.account.address;
const usdc = contract("usdc");
const registrar = contract("ensEthRegistrar");
const step = (msg: string) => console.log(`• ${msg}`);

/** Who holds `name`: nobody yet, this wallet, or someone else (e.g. an Owner it was transferred to). */
async function holderOf(name: string): Promise<"free" | "mine" | "other"> {
  const holder = await getOwner(pub, { name });
  if (isAddressEqual(holder, zeroAddress)) return "free";
  return isAddressEqual(holder, me) ? "mine" : "other";
}

// 0. Preflight: the wallet can pay for what is left to do.
const rootHolder = await holderOf(ENS_ROOT);
if (rootHolder === "other") throw new Error(`${ENS_ROOT} is held by another wallet, not ${me}`);
const rootIsMine = rootHolder === "mine";
const eth = await pub.getBalance({ address: me });
step(`wallet ${me}: ${formatEther(eth)} Sepolia ETH`);
if (eth === 0n) throw new Error("wallet has no Sepolia ETH; fund it from a faucet first");
let price = 0n;
if (!rootIsMine) {
  if (!(await getAvailable(pub, { name: ENS_ROOT }))) throw new Error(`${ENS_ROOT} is not available`);
  const { base, premium } = await getRegisterPrice(pub, { label: rootLabel, duration: BigInt(DURATION), paymentToken: usdc });
  price = base + premium;
  const balance = await pub.readContract({ address: usdc, abi: erc20Abi, functionName: "balanceOf", args: [me] });
  step(`registering ${ENS_ROOT} costs ${formatUnits(price, 6)} USDC; wallet has ${formatUnits(balance, 6)}`);
  if (balance < price) {
    // ENS's Sepolia USDC is a test token with an open mint.
    await confirmed(pub, await wallet.writeContract({ address: usdc, abi: TEST_USDC_MINT, functionName: "mint", args: [me, price - balance] }));
    step(`minted ${formatUnits(price - balance, 6)} test USDC`);
  }
}

// 1. One resolver for every name.
if (!deployments.resolver) {
  deployments.resolver = await deployResolver(pub, wallet);
  save();
  step(`deployed PermissionedResolver ${deployments.resolver}`);
}
const resolver = deployments.resolver;

/**
 * The UserRegistry for `name`'s children. For a name that exists, the chain says which (so a lost or
 * stale deployments file can't point us at the wrong one); otherwise the saved one, or a new one.
 */
async function registryFor(name: string, parentRegistry: Address, label: string, exists: boolean): Promise<Address> {
  const onChain = exists ? await getNameRegistryAddress(pub, { registryAddress: parentRegistry, label }) : zeroAddress;
  let registry = isAddressEqual(onChain, zeroAddress) ? deployments.registries[name] : onChain;
  if (!registry) {
    registry = await deployUserRegistry(pub, wallet);
    step(`deployed UserRegistry for ${name}: ${registry}`);
  }
  if (registry !== deployments.registries[name]) {
    deployments.registries[name] = registry;
    save();
  }
  return registry;
}
// ensjs's `ensRegistry` is the .eth registry, which holds second-level names like the root.
const rootRegistry = await registryFor(ENS_ROOT, contract("ensRegistry"), rootLabel, rootIsMine);

// 2. Register the root: commit, wait out the commitment age, approve USDC, register.
if (!rootIsMine) {
  const params = { label: rootLabel, owner: me, duration: DURATION, secret: randomSecret(), resolverAddress: resolver, subregistryAddress: rootRegistry };
  await confirmed(pub, await commitName(wallet, params));
  const allowance = await pub.readContract({ address: usdc, abi: erc20Abi, functionName: "allowance", args: [me, registrar] });
  if (allowance < price) {
    await confirmed(pub, await wallet.writeContract({ address: usdc, abi: erc20Abi, functionName: "approve", args: [registrar, price] }));
  }
  step("committed and approved USDC; waiting 65s for the commitment to mature");
  await sleep(65_000);
  await confirmed(pub, await registerName(wallet, params));
  step(`registered ${ENS_ROOT}`);
}

// 3. Names and text records. Subnames expire with their parent; records go one transaction per name,
//    only for records that differ.
async function createName(parent: string, parentRegistry: Address, label: string, subregistry: Address) {
  await confirmed(
    pub,
    await createSubname(wallet, {
      registryAddress: parentRegistry,
      label,
      owner: me,
      subregistryAddress: subregistry,
      resolverAddress: resolver,
      roleBitmap: NAME_ROLES,
      expires: await getExpiry(pub, { name: parent }),
    }),
  );
  step(`created ${label}.${parent}`);
}
const reader = new EnsTextReader(pub);
async function writeRecords({ name, texts }: NameRecords) {
  const current = await reader.getTexts(name, Object.keys(texts));
  const changed = Object.entries(texts).filter(([k, v]) => current[k] !== v).map(([key, value]) => ({ key, value }));
  if (!changed.length) return;
  await confirmed(pub, await setRecords(wallet, { name, resolverAddress: resolver, texts: changed }));
  step(`set ${changed.length} record(s) on ${name}`);
}
await writeRecords(plan[0]);

// Each Owner name under the root, then its Member names.
for (const owner of owners) {
  const owned = ownerName(ENS_ROOT, owner.label);
  const holder = await holderOf(owned);
  if (holder === "other") {
    // Transferred to the Owner's wallet: its names and records are the Owner's now.
    step(`skipping ${owned}: held by another wallet`);
    continue;
  }
  const ownerRegistry = await registryFor(owned, rootRegistry, owner.label, holder === "mine");
  if (holder === "free") await createName(ENS_ROOT, rootRegistry, owner.label, ownerRegistry);
  const members = new Set<string>();
  for (const m of owner.members) {
    const name = memberName(owned, m.label);
    const memberHolder = await holderOf(name);
    if (memberHolder === "free") await createName(owned, ownerRegistry, m.label, zeroAddress);
    if (memberHolder !== "other") members.add(name);
  }
  const [ownerRecords, ...memberRecords] = planRecords(ENS_ROOT, rootSpec, [owner]).slice(1);
  for (const r of [ownerRecords, ...memberRecords.filter((r) => members.has(r.name))]) await writeRecords(r);
}

// 4. Read everything back from the chain.
const result = await readBack(reader, ENS_ROOT, owners.map((o) => o.label));
console.log(`\n${formatReadBack(result)}`);
process.exitCode = result.problems.length ? 1 : 0;
