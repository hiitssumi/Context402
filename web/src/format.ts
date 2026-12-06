import { GatewayError } from "./api.js";

export const SEPOLIA_CHAIN_ID = 11155111;

export function describeError(err: unknown): string {
  if (err instanceof GatewayError) return `Gateway ${err.status}: ${err.message} — ${err.hint}`;
  return err instanceof Error ? err.message : String(err);
}

export const shortAddress = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;

export const when = (rfc3339: string | null) => (rfc3339 ? new Date(rfc3339).toLocaleString() : "not set");
