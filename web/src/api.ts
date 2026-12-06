import { signRequest, type Signer } from "./signing.js";

export type Visibility = "private" | "published";
export type SliceSource = "paste" | "pdf" | "notion" | "drive";

/** One Slice as the Owner dashboard lists it (the Gateway's listing fields). */
export interface Slice {
  id: string;
  title: string;
  tags: string[];
  visibility: Visibility;
  source: SliceSource;
  sourceUrl: string | null;
  sourceUpdatedAt: string | null;
  demo: boolean;
}

export interface PasteSlice {
  title: string;
  text: string;
  tags: string[];
  visibility: Visibility;
  sourceUpdatedAt?: string;
}

export interface SlicePatch {
  tags?: string[];
  visibility?: Visibility;
  sourceUpdatedAt?: string;
}

/** A Gateway error with its HTTP status (0 = the Gateway could not be reached). */
export class GatewayError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "GatewayError";
    this.status = status;
  }

  /** What the Owner can do about it, for the UI. */
  get hint(): string {
    switch (this.status) {
      case 0:
        return "Check VITE_GATEWAY_URL and that the Gateway is running.";
      case 400:
        return "Check the fields and try again.";
      case 401:
        return "The Gateway rejected the signature: check the wallet's clock, then reconnect.";
      case 403:
        return "The connected wallet does not hold this ENS name.";
      default:
        return "Try again, or check the Gateway logs.";
    }
  }
}

async function call<T>(gatewayUrl: string, method: string, path: string, body: unknown, signer: Signer): Promise<T> {
  const req = await signRequest(gatewayUrl, method, path, body, signer);
  let res: Response;
  try {
    res = await fetch(req.url, req.init);
  } catch {
    throw new GatewayError(0, `Cannot reach the Gateway at ${gatewayUrl}`);
  }
  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as { error?: unknown } | null;
    const message = typeof payload?.error === "string" ? payload.error : res.statusText || `HTTP ${res.status}`;
    throw new GatewayError(res.status, message);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** Every Slice of the Owner (Private and Published). */
export async function listSlices(gatewayUrl: string, ens: string, signer: Signer): Promise<Slice[]> {
  const { slices } = await call<{ slices: Slice[] }>(
    gatewayUrl,
    "GET",
    `/v1/owners/${encodeURIComponent(ens)}/slices`,
    undefined,
    signer,
  );
  return slices;
}

/** Paste upload: one Slice from pasted text (the Gateway indexes its Chunks). */
export async function createPasteSlice(
  gatewayUrl: string,
  ens: string,
  signer: Signer,
  slice: PasteSlice,
): Promise<{ slice: Slice; chunks: number }> {
  return call(gatewayUrl, "POST", `/v1/owners/${encodeURIComponent(ens)}/slices`, slice, signer);
}

/** Edits the Owner-set Slice fields: tags, visibility, and source date. */
export async function updateSlice(gatewayUrl: string, id: string, signer: Signer, patch: SlicePatch): Promise<Slice> {
  return call(gatewayUrl, "PATCH", `/v1/slices/${encodeURIComponent(id)}`, patch, signer);
}
