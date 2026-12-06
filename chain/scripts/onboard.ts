// Onboards an Owner (ADR-0011): creates <label>.<root> held by the Owner wallet, with its own
// PermissionedResolver and UserRegistry where the Owner holds every role. Paid by the root's wallet.
// Usage: npm run onboard -- <label> <owner address> [--gas <Sepolia ETH to send the Owner>]
import { getNameRegistryAddress, getExpiry, getOwner } from "@ensdomains/ensjs/public/v2";
import { createSubname } from "@ensdomains/ensjs/wallet/v2";
import { getAddress, isAddress, isAddressEqual, parseEther, zeroAddress } from "viem";
import { ENS_ROOT, SEPOLIA_RPC_URL, walletKey } from "../src/config.js";
import { confirmed, contract, deployResolver, deployUserRegistry, NAME_ROLES, publicClientFor, walletClientFor } from "../src/ens.js";
import { isLabel, ownerName } from "../src/records.js";

const [label, ownerArg, flag, gasArg] = process.argv.slice(2);
if (!label || !isLabel(label) || !ownerArg || !isAddress(ownerArg) || (flag !== undefined && (flag !== "--gas" || !gasArg))) {
  throw new Error("usage: npm run onboard -- <label> <owner address> [--gas <Sepolia ETH>]");
}
const owner = getAddress(ownerArg);
const name = ownerName(ENS_ROOT, label);
const pub = publicClientFor(SEPOLIA_RPC_URL);
const wallet = walletClientFor(SEPOLIA_RPC_URL, walletKey());
const step = (msg: string) => console.log(`• ${msg}`);

const holder = await getOwner(pub, { name });
if (isAddressEqual(holder, owner)) {
  step(`${name} is already held by ${owner}`);
} else if (!isAddressEqual(holder, zeroAddress)) {
  throw new Error(`${name} is already held by ${holder}`);
} else {
  const rootRegistry = await getNameRegistryAddress(pub, { registryAddress: contract("ensRegistry"), label: ENS_ROOT.split(".")[0] });
  if (isAddressEqual(rootRegistry, zeroAddress)) throw new Error(`${ENS_ROOT} has no registry for its children; run publish first`);
  const resolver = await deployResolver(pub, wallet, owner);
  step(`deployed the Owner's PermissionedResolver ${resolver}`);
  const registry = await deployUserRegistry(pub, wallet, owner);
  step(`deployed the Owner's UserRegistry ${registry}`);
  await confirmed(
    pub,
    await createSubname(wallet, {
      registryAddress: rootRegistry,
      label,
      owner,
      subregistryAddress: registry,
      resolverAddress: resolver,
      roleBitmap: NAME_ROLES,
      expires: await getExpiry(pub, { name: ENS_ROOT }),
    }),
  );
  step(`created ${name}, held by ${owner}`);
}

if (gasArg) {
  await confirmed(pub, await wallet.sendTransaction({ to: owner, value: parseEther(gasArg) }));
  step(`sent ${gasArg} Sepolia ETH to ${owner} for gas`);
}
step(`next: ${owner} connects to the dashboard and edits ${name}'s Roles and Members`);
