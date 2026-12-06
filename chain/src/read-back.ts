// Reads everything Context402 published under the root back from ENS and checks it holds together.
import { HEDERA_ACCOUNT, KEYS, parseRoles, type NameRecords, type Roles } from "./records.js";

export interface TextReader {
  /** The given text records of `name`; null for each one that isn't set. */
  getTexts(name: string, keys: readonly string[]): Promise<Record<string, string | null>>;
}

export interface ReadBack {
  /** Records that are set, per name read, in reading order. */
  names: NameRecords[];
  problems: string[];
}

/** Reads the root, then each Owner, then the Members the Owner's own `context402-members` lists. */
export async function readBack(reader: TextReader, root: string, ownerLabels: string[]): Promise<ReadBack> {
  const out: ReadBack = { names: [], problems: [] };
  const read = async (name: string, keys: readonly string[]) => {
    const texts = await reader.getTexts(name, [...keys, "description"]);
    for (const k of keys) if (texts[k] == null) out.problems.push(`${name}: ${k} is not set`);
    const set = Object.fromEntries(Object.entries(texts).filter((e): e is [string, string] => e[1] != null));
    out.names.push({ name, texts: set });
    return set;
  };

  await read(root, KEYS.root);
  for (const label of ownerLabels) {
    const ownerName = `${label}.${root}`;
    const owner = await read(ownerName, KEYS.owner);
    let roles: Roles | null = null;
    if (owner["context402-roles"] != null) {
      try {
        roles = parseRoles(owner["context402-roles"]);
      } catch (e) {
        out.problems.push(`${ownerName}: context402-roles is not valid (${(e as Error).message})`);
      }
    }
    if (owner["context402-payout"] != null && !HEDERA_ACCOUNT.test(owner["context402-payout"])) {
      out.problems.push(`${ownerName}: context402-payout is not a Hedera account`);
    }
    const members = (owner["context402-members"] ?? "").split(",").map((m) => m.trim()).filter(Boolean);
    for (const m of members) {
      const memberName = `${m}.${ownerName}`;
      const member = await read(memberName, KEYS.member);
      const account = member["hedera-account"];
      if (account != null && !HEDERA_ACCOUNT.test(account)) out.problems.push(`${memberName}: hedera-account is not a Hedera account`);
      const role = member["context402-role"];
      if (role != null && roles && !Object.hasOwn(roles, role)) {
        out.problems.push(`${memberName}: Role "${role}" is not in ${ownerName}'s context402-roles`);
      }
    }
  }
  return out;
}

export function formatReadBack({ names, problems }: ReadBack): string {
  const blocks = names.map(({ name, texts }) => [name, ...Object.entries(texts).map(([k, v]) => `  ${k}: ${v}`)].join("\n"));
  blocks.push(problems.length ? ["Problems:", ...problems.map((p) => `  ${p}`)].join("\n") : "All records present.");
  return blocks.join("\n\n");
}
