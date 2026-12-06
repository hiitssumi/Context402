import { normalize } from "viem/ens";

/** Resolves an ENS text record (the real one uses viem; tests inject a fake). */
export type EnsTextLookup = (name: string, key: string) => Promise<string | null>;

/** ENSIP-26 record that advertises an Owner's MCP endpoint. */
export const MCP_ENDPOINT_KEY = "agent-endpoint[mcp]";

/**
 * The Gateway base URL: the origin of the Owner's `agent-endpoint[mcp]` record, or GATEWAY_URL
 * for local development. Nothing is hard-coded.
 */
export async function discoverGatewayBase(owner: string, lookup: EnsTextLookup, gatewayUrl?: string): Promise<string> {
  if (gatewayUrl) return origin(gatewayUrl, "GATEWAY_URL", true);
  const name = normalize(owner);
  const endpoint = await lookup(name, MCP_ENDPOINT_KEY);
  if (!endpoint) {
    throw new Error(`No ${MCP_ENDPOINT_KEY} text record for ${name}. Set that record on the Owner's ENS name, or set GATEWAY_URL for local development.`);
  }
  return origin(endpoint, `${MCP_ENDPOINT_KEY} of ${name}`, false);
}

/**
 * An ENS-derived endpoint must be https; the GATEWAY_URL local-dev override may be http only on
 * the loopback interface (a plain-http remote endpoint would expose signed requests).
 */
function origin(url: string, what: string, allowLocalHttp: boolean): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`${what} is not a valid URL: ${url}`);
  }
  if (parsed.protocol === "https:") return parsed.origin;
  if (allowLocalHttp && parsed.protocol === "http:" && isLoopback(parsed.hostname)) return parsed.origin;
  throw new Error(
    allowLocalHttp
      ? `${what} must be an https URL (http is allowed only for localhost/127.0.0.1): ${url}`
      : `${what} must be an https URL: ${url}`,
  );
}

function isLoopback(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}
