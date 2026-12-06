import { MIRROR_TIMEOUT_MS } from "./gateway.js";

export interface AccountKeyCheck {
  account: string;
  /** The configured key's public key (`PublicKey.toStringRaw()`). */
  publicKeyRaw: string;
  mirrorUrl: string;
  fetch: typeof fetch;
}

/**
 * Startup check: the mirror node's public key for HEDERA_ACCOUNT_ID must be the configured key's.
 * A wrong account/key pair would otherwise only fail on the first signed request.
 */
export async function verifyAccountKey({ account, publicKeyRaw, mirrorUrl, fetch }: AccountKeyCheck): Promise<void> {
  const url = `${mirrorUrl.replace(/\/+$/, "")}/accounts/${encodeURIComponent(account)}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(MIRROR_TIMEOUT_MS) });
  if (response.status === 404) {
    throw new Error(`Hedera account ${account} is unknown to the mirror node (${url}); check HEDERA_ACCOUNT_ID and the mirror node network.`);
  }
  if (!response.ok) throw new Error(`Mirror node returned ${response.status} for Hedera account ${account}`);
  const body = (await response.json().catch(() => null)) as { key?: { _type?: string; key?: string } | null } | null;
  const accountKey = body?.key?.key;
  if (!accountKey) throw new Error(`Mirror node returned no single key for Hedera account ${account}; a key list cannot sign requests.`);
  if (accountKey.toLowerCase() !== publicKeyRaw.toLowerCase()) {
    throw new Error(
      `HEDERA_PRIVATE_KEY does not belong to account ${account}: the account's public key is ${accountKey}, the configured key's is ${publicKeyRaw}.`,
    );
  }
}
