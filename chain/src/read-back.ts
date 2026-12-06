// Reads everything Context402 published under the root back from ENS and checks it holds together.
import { isHederaAccount, KEYS, memberName, ownerName, parseRoles, PLACEHOLDER_ACCOUNT, type NameRecords, type Roles } from "./records.js";

export interface TextReader {
  /** The given text records of `name`; null for each one that isn't set. */
  getTexts(name: string, keys: readonly string[]): Promise<Record<string, string | null>>;
}

export interface ReadBack {
  /** Records that are set, per name read, in reading order. */
  names: NameRecords[];
  problems: string[];
  /** Records still holding PLACEHOLDER_ACCOUNT. */
  placeholders: string[];
}

/** Reads the root, then each Owner, then the Members the Owner's own `context402-members` lists. */
export async function readBack(reader: TextReader, root: string, ownerLabels: string[]): Promise<ReadBack> {
  const out: ReadBack = { names: [], problems: [], placeholders: [] };
  const read = async (name: string, keys: readonly string[]) => {
    const texts = await reader.getTexts(name, [...keys, "description"]);
    for (const k of keys) if (texts[k] == null) out.problems.push(`${name}: ${k} is not set`);
    const set = Object.fromEntries(Object.entries(texts).filter((e): e is [string, string] => e[1] != null));
    out.names.push({ name, texts: set });
    return set;
  };

  await read(root, KEYS.root);
  for (const label of ownerLabels) {
    const owned = ownerName(root, label);
    const owner = await read(owned, KEYS.owner);
    let roles: Roles | null = null;
    if (owner["context402-roles"] != null) {
      try {
        roles = parseRoles(owner["context402-roles"]);
      } catch (e) {
        out.problems.push(`${owned}: context402-roles is not valid (${(e as Error).message})`);
      }
    }
    checkAccount(out, owned, "context402-payout", owner["context402-payout"]);
    const members = (owner["context402-members"] ?? "").split(",").map((m) => m.trim()).filter(Boolean);
    for (const m of members) {
      const name = memberName(owned, m);
      const member = await read(name, KEYS.member);
      checkAccount(out, name, "hedera-account", member["hedera-account"]);
      const role = member["context402-role"];
      if (role != null && roles && !Object.hasOwn(roles, role)) {
        out.problems.push(`${name}: Role "${role}" is not in ${owned}'s context402-roles`);
      }
    }
  }
  return out;
}

function checkAccount(out: ReadBack, name: string, key: string, value: string | undefined) {
  if (value == null) return;
  if (!isHederaAccount(value)) out.problems.push(`${name}: ${key} is not a Hedera account`);
  else if (value === PLACEHOLDER_ACCOUNT) out.placeholders.push(`${name}: ${key}`);
}

export function formatReadBack({ names, problems, placeholders }: ReadBack): string {
  const blocks = names.map(({ name, texts }) => [name, ...Object.entries(texts).map(([k, v]) => `  ${k}: ${v}`)].join("\n"));
  if (placeholders.length) blocks.push([`Placeholder accounts (${PLACEHOLDER_ACCOUNT}), not created yet:`, ...placeholders.map((p) => `  ${p}`)].join("\n"));
  blocks.push(problems.length ? ["Problems:", ...problems.map((p) => `  ${p}`)].join("\n") : "All records present.");
  return blocks.join("\n\n");
}
