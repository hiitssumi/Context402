// Prints every record Context402 published under the root, read from Sepolia.
// Usage: npm run read-back [-- <owner label>...]   (default: the Owners in src/owners.ts)
import { ENS_ROOT, SEPOLIA_RPC_URL } from "../src/config.js";
import { EnsTextReader, publicClientFor } from "../src/ens.js";
import { owners } from "../src/owners.js";
import { formatReadBack, readBack } from "../src/read-back.js";

const labels = process.argv.slice(2).length ? process.argv.slice(2) : owners.map((o) => o.label);
const result = await readBack(new EnsTextReader(publicClientFor(SEPOLIA_RPC_URL)), ENS_ROOT, labels);
console.log(formatReadBack(result));
process.exitCode = result.problems.length ? 1 : 0;
