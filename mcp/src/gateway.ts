import type { Payer, PaymentResponse, Quote } from "./payer.js";
import type { RequestSigner } from "./signer.js";

const TINYBARS_PER_HBAR = 100_000_000n;

/** Every Gateway request is bounded; the paid retry waits longer (settlement + the whole query). */
export const GATEWAY_TIMEOUT_MS = 15_000;
export const PAID_RETRY_TIMEOUT_MS = 60_000;
/** Mirror-node reads are bounded too; a 404 is retried a few times because the node can lag consensus. */
export const MIRROR_TIMEOUT_MS = 15_000;
export const MIRROR_ATTEMPTS = 4;
const MIRROR_RETRY_DELAY_MS = 150;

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
  /** Base of a HashScan transaction page, e.g. `https://hashscan.io/testnet/transaction`. */
  hashscanBaseUrl: string;
  /** Delay between mirror-node retries (tests set 0). */
  retryDelayMs?: number;
}

export interface SliceSummary {
  id: string;
  title: string;
  tags: string[];
  visibility: string;
  /** RFC 3339 as asserted by the Owner, or null when the source date is unset. */
  sourceUpdatedAt: string | null;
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

export interface OnChainLink {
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
  settlement: OnChainLink | null;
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
    try {
      response = await call(ctx, "POST", "/v1/query", body, payment, PAID_RETRY_TIMEOUT_MS);
    } catch (error) {
      throw paymentUncertain(quote, `the paid request failed: ${messageOf(error)}`);
    }
    if (response.status === 403) throw rejected(response);
    if (response.status !== 200) throw paymentUncertain(quote, gatewayError(response));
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
    settlement: result?.settlement ?? null,
    payout: result?.payout ?? null,
    receipt: result?.receipt ?? null,
  };
}

/** Reads a Receipt from the Hedera mirror node and links its HCS transaction on HashScan. */
export async function getReceipt(ctx: GatewayContext, input: { topicId: string; sequence: number }): Promise<ReceiptResult> {
  const what = `topic ${input.topicId} message ${input.sequence}`;
  const first = await mirrorJson<MirrorMessage>(ctx, `${mirrorBase(ctx)}/topics/${encodeURIComponent(input.topicId)}/messages/${input.sequence}`, what);
  const receipt = parseReceipt(await messageBytes(ctx, input, first, what));
  const txId = mirrorTransactionId(first.chunk_info?.initial_transaction_id);
  return { receipt, hashscanUrl: txId ? `${ctx.hashscanBaseUrl}/${txId}` : null };
}

interface MirrorMessage {
  message?: string;
  consensus_timestamp?: string;
  sequence_number?: number;
  chunk_info?: { initial_transaction_id?: unknown; number?: number; total?: number };
}

/**
 * Receipts over ~1 KB are split into several HCS messages sharing one initial transaction id. Fetch
 * the neighbours, keep that transaction's chunks, order them by `chunk_info.number` and concatenate
 * (the same reassembly as `gateway/src/adapters/mirror-node.ts`).
 */
async function messageBytes(ctx: GatewayContext, input: { topicId: string; sequence: number }, first: MirrorMessage, what: string): Promise<Buffer> {
  const total = first.chunk_info?.total;
  if (typeof total !== "number" || total <= 1) {
    if (typeof first.message !== "string") throw new ToolError("Mirror node message has no base64 `message` field");
    return Buffer.from(first.message, "base64");
  }
  const initial = mirrorTransactionId(first.chunk_info?.initial_transaction_id);
  const from = Math.max(1, input.sequence - total + 1);
  const url = `${mirrorBase(ctx)}/topics/${encodeURIComponent(input.topicId)}/messages?sequencenumber=gte:${from}&limit=${2 * total}&order=asc`;
  const list = await mirrorJson<{ messages?: MirrorMessage[] }>(ctx, url, `chunks of ${what}`);
  const parts = new Map<number, string>();
  for (const message of [first, ...(list.messages ?? [])]) {
    const number = message.chunk_info?.number;
    const id = mirrorTransactionId(message.chunk_info?.initial_transaction_id);
    if (typeof number !== "number" || (initial !== null && id !== initial)) continue;
    parts.set(number, message.message ?? "");
  }
  if (parts.size < total) {
    throw new ToolError(`Receipt on ${what} spans ${total} mirror-node messages but only ${parts.size} were found; the Receipt is incomplete.`);
  }
  return Buffer.concat(
    [...parts.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, message]) => Buffer.from(message, "base64")),
  );
}

function slice(raw: unknown): SliceSummary {
  const s = (raw ?? {}) as Record<string, unknown>;
  return {
    id: String(s.id ?? ""),
    title: String(s.title ?? ""),
    tags: Array.isArray(s.tags) ? s.tags.map(String) : [],
    visibility: String(s.visibility ?? ""),
    sourceUpdatedAt: typeof s.sourceUpdatedAt === "string" ? s.sourceUpdatedAt : null,
  };
}

/** Signs and sends one request; `extraHeaders` carries the x402 payment on the paid retry. */
async function call(
  ctx: GatewayContext,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {},
  timeoutMs = GATEWAY_TIMEOUT_MS,
): Promise<PaymentResponse> {
  const raw = body === undefined ? "" : JSON.stringify(body);
  const headers = { "content-type": "application/json", ...ctx.signer.signedHeaders(method, path, raw), ...extraHeaders };
  const response = await ctx.fetch(`${ctx.baseUrl.replace(/\/+$/, "")}${path}`, {
    method,
    headers,
    body: raw || undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  return { status: response.status, headers: response.headers, body: await readJson(response) };
}

/** GETs a mirror-node URL, retrying a 404 a bounded number of times (the node can lag consensus). */
async function mirrorJson<T>(ctx: GatewayContext, url: string, what: string): Promise<T> {
  let failure: { status: number; body: unknown } | null = null;
  for (let attempt = 1; attempt <= MIRROR_ATTEMPTS; attempt++) {
    if (attempt > 1) await sleep(ctx.retryDelayMs ?? MIRROR_RETRY_DELAY_MS);
    const response = await ctx.fetch(url, { signal: AbortSignal.timeout(MIRROR_TIMEOUT_MS) });
    const body = await readJson(response);
    if (response.ok) return body as T;
    failure = { status: response.status, body };
    if (response.status !== 404) break;
  }
  throw new ToolError(`Mirror node returned ${failure?.status ?? "no response"} for ${what}${mirrorDetail(failure?.body ?? null)}`);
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

/** After a payment was made we must not leave the agent thinking the money vanished. */
function paymentUncertain(quote: Quote, detail: string): ToolError {
  const which = quote.quoteId ? `quote ${quote.quoteId}` : "the quote id from the 402";
  return new ToolError(
    `The payment may have settled: the paid retry did not return a result (${detail}). Check ${which} on the Gateway ledger (GET /v1/ledger) or on the Hedera mirror node before paying again.`,
  );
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

function parseReceipt(bytes: Buffer): unknown {
  try {
    return JSON.parse(bytes.toString("utf8"));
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

function mirrorDetail(body: unknown): string {
  const detail = body as { _status?: { messages?: unknown } } | null;
  const messages = detail?._status?.messages;
  return Array.isArray(messages) && messages.length > 0 ? `: ${messages.join("; ")}` : "";
}

function mirrorBase(ctx: GatewayContext): string {
  return ctx.mirrorUrl.replace(/\/+$/, "");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
