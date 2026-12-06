import type { Payer, PaymentResponse, Quote } from "./payer.js";
import type { RequestSigner } from "./signer.js";

const HASHSCAN_TESTNET = "https://hashscan.io/testnet/transaction";
const TINYBARS_PER_HBAR = 100_000_000n;

/** A failure an MCP client should show to the agent as-is (refusal, rejection, Gateway error). */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolError";
  }
}

/** Everything the tools need; tests inject a fake fetch, signer, payer and clock. */
export interface GatewayContext {
  baseUrl: string;
  owner: string;
  signer: RequestSigner;
  payer: Payer;
  fetch: typeof fetch;
  maxQuoteTinybars: bigint;
  mirrorUrl: string;
}

export interface SliceSummary {
  id: string;
  title: string;
  tags: string[];
  visibility?: string;
  sourceUpdatedAt?: string;
}

export interface CatalogResult {
  role: string | null;
  slices: SliceSummary[];
}

export interface ReceiptLink {
  topicId: string;
  sequence: number;
  txId: string;
  hashscanUrl: string;
}

export interface QueryResult {
  answer: string | null;
  partial: boolean;
  citations: unknown[];
  steps: unknown[];
  charged: string;
  refund: unknown;
  payout: unknown;
  receipt: ReceiptLink | null;
}

export interface ReceiptResult {
  receipt: unknown;
  hashscanUrl: string | null;
}

/** The Owner's readable Slices and this Budget Wallet's Role (signed `GET /v1/owners/:ens/catalog`). */
export async function listSlices(ctx: GatewayContext): Promise<CatalogResult> {
  const response = await call(ctx, "GET", `/v1/owners/${encodeURIComponent(ctx.owner)}/catalog`);
  if (response.status !== 200) throw new ToolError(`Catalog request failed: ${gatewayError(response)}`);
  const body = response.body as { role?: unknown; slices?: unknown } | null;
  const slices = Array.isArray(body?.slices) ? body.slices.map(slice) : [];
  return { role: typeof body?.role === "string" ? body.role : null, slices };
}

/**
 * Asks the Owner's context a question (signed `POST /v1/query`). A 402 Capped Quote is paid from
 * the Budget Wallet unless it exceeds MAX_QUOTE_HBAR; the identical signed body is retried.
 */
export async function queryContext(ctx: GatewayContext, input: { question: string; maxSteps?: number }): Promise<QueryResult> {
  const body = { owner: ctx.owner, question: input.question, ...(input.maxSteps === undefined ? {} : { maxSteps: input.maxSteps }) };
  let response = await call(ctx, "POST", "/v1/query", body);
  if (response.status === 403) throw rejected(response);
  if (response.status === 402) {
    const quote = ctx.payer.quote(response);
    refuseAboveCeiling(ctx, quote);
    const payment = await ctx.payer.payment(response);
    response = await call(ctx, "POST", "/v1/query", body, payment);
    if (response.status === 403) throw rejected(response);
  }
  if (response.status !== 200) throw new ToolError(`Query failed: ${gatewayError(response)}`);
  const result = response.body as (Partial<QueryResult> & { receipt?: ReceiptLink | null }) | null;
  return {
    answer: result?.answer ?? null,
    partial: Boolean(result?.partial),
    citations: result?.citations ?? [],
    steps: result?.steps ?? [],
    charged: String(result?.charged ?? ""),
    refund: result?.refund ?? null,
    payout: result?.payout ?? null,
    receipt: result?.receipt ?? null,
  };
}

/** Reads a Receipt from the Hedera mirror node and links its HCS transaction on HashScan. */
export async function getReceipt(ctx: GatewayContext, input: { topicId: string; sequence: number }): Promise<ReceiptResult> {
  const url = `${ctx.mirrorUrl.replace(/\/+$/, "")}/topics/${encodeURIComponent(input.topicId)}/messages/${input.sequence}`;
  const response = await ctx.fetch(url);
  const body = (await readJson(response)) as MirrorMessage | null;
  if (!response.ok) {
    throw new ToolError(`Mirror node returned ${response.status} for topic ${input.topicId} message ${input.sequence}${mirrorDetail(body)}`);
  }
  if (typeof body?.message !== "string") throw new ToolError("Mirror node message has no base64 `message` field");
  const receipt = parseReceipt(body.message);
  const txId = mirrorTransactionId(body.chunk_info?.initial_transaction_id);
  return { receipt, hashscanUrl: txId ? `${HASHSCAN_TESTNET}/${txId}` : null };
}

interface MirrorMessage {
  message?: string;
  consensus_timestamp?: string;
  chunk_info?: { initial_transaction_id?: unknown };
}

function slice(raw: unknown): SliceSummary {
  const s = (raw ?? {}) as Record<string, unknown>;
  return {
    id: String(s.id ?? ""),
    title: String(s.title ?? ""),
    tags: Array.isArray(s.tags) ? s.tags.map(String) : [],
    visibility: typeof s.visibility === "string" ? s.visibility : undefined,
    sourceUpdatedAt: typeof s.sourceUpdatedAt === "string" ? s.sourceUpdatedAt : undefined,
  };
}

/** Signs and sends one request; `extraHeaders` carries the x402 payment on the paid retry. */
async function call(ctx: GatewayContext, method: "GET" | "POST", path: string, body?: unknown, extraHeaders: Record<string, string> = {}): Promise<PaymentResponse> {
  const raw = body === undefined ? "" : JSON.stringify(body);
  const headers = { "content-type": "application/json", ...ctx.signer.signedHeaders(method, path, raw), ...extraHeaders };
  const response = await ctx.fetch(`${ctx.baseUrl.replace(/\/+$/, "")}${path}`, { method, headers, body: raw || undefined });
  return { status: response.status, headers: response.headers, body: await readJson(response) };
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function gatewayError(response: PaymentResponse): string {
  const body = response.body as { error?: unknown } | null;
  return typeof body?.error === "string" ? body.error : `Gateway returned ${response.status}`;
}

function rejected(response: PaymentResponse): ToolError {
  const body = response.body as { error?: unknown; rejection?: { hashscanUrl?: unknown } | null } | null;
  const reason = typeof body?.error === "string" ? body.error : "Access Check failed";
  const link = typeof body?.rejection?.hashscanUrl === "string" ? body.rejection.hashscanUrl : null;
  return new ToolError(`Query rejected: ${reason}${link ? ` (rejection on HashScan: ${link})` : ""}`);
}

function refuseAboveCeiling(ctx: GatewayContext, quote: Quote): void {
  if (quote.amountTinybars > ctx.maxQuoteTinybars) {
    throw new ToolError(
      `Capped Quote of ${formatHbar(quote.amountTinybars)} ℏ exceeds MAX_QUOTE_HBAR (${formatHbar(ctx.maxQuoteTinybars)} ℏ); refusing to pay. Lower maxSteps or raise MAX_QUOTE_HBAR.`,
    );
  }
}

/** 1,500,000 tinybars → "0.015" HBAR. */
export function formatHbar(tinybars: bigint): string {
  const whole = tinybars / TINYBARS_PER_HBAR;
  const fraction = (tinybars % TINYBARS_PER_HBAR).toString().padStart(8, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : `${whole}`;
}

function parseReceipt(base64: string): unknown {
  try {
    return JSON.parse(Buffer.from(base64, "base64").toString("utf8"));
  } catch {
    throw new ToolError("HCS message is not valid JSON");
  }
}

/** Mirror `initial_transaction_id` → `0.0.x-<sec>-<nanos 9 digits>` (HashScan's transaction page). */
export function mirrorTransactionId(initial: unknown): string | null {
  if (typeof initial === "string" && initial.length > 0) return initial;
  if (!initial || typeof initial !== "object") return null;
  const id = initial as { account_id?: unknown; transaction_valid_start?: unknown };
  if (typeof id.account_id !== "string" || typeof id.transaction_valid_start !== "string") return null;
  const [seconds, nanos = "0"] = id.transaction_valid_start.split(".");
  if (!seconds) return null;
  return `${id.account_id}-${seconds}-${nanos.padEnd(9, "0").slice(0, 9)}`;
}

function mirrorDetail(body: MirrorMessage | null): string {
  const detail = body as { _status?: { messages?: unknown } } | null;
  const messages = detail?._status?.messages;
  return Array.isArray(messages) && messages.length > 0 ? `: ${messages.join("; ")}` : "";
}
