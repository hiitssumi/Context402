import { normalize } from "viem/ens";

/** ENSIP-15 normalized name, or null if it isn't a valid ENS name. */
export function parseEnsName(raw: string): string | null {
  try {
    const name = normalize(raw);
    return name.split(".").every(Boolean) ? name : null;
  } catch {
    return null;
  }
}
