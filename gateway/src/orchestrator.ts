// The orchestration loop of a query (ADR-0002, ADR-0012): inference Steps that may ask for Chunk
// fetches, each metered, until the model answers or the next Step would pass the Capped Quote.
import type { ChatMessage, ChunkHit, InferenceService, Tinybars, ToolSpec } from "./adapters/types.js";

export const INFERENCE_PRICE: Tinybars = 5_000_000n; // 0.05 ℏ
export const CHUNK_FETCH_PRICE: Tinybars = 1_000_000n; // 0.01 ℏ

export interface Step {
  type: "inference" | "chunk_fetch";
  cost: string; // tinybars
  sliceIds?: string[];
}

export interface Outcome {
  /** The model's answer; null when the cap was hit first. */
  answer: string | null;
  partial: boolean;
  steps: Step[];
  /** Sum of Steps, or the full cap when partial. */
  charged: Tinybars;
  /** Every Chunk the model was given. */
  hits: ChunkHit[];
}

const FETCH_TOOL: ToolSpec = {
  name: "fetch_chunks",
  description: "Search the Owner's context for Chunks relevant to a query. Returns Chunks of text with their Slice ids.",
  parameters: {
    type: "object",
    properties: { query: { type: "string" }, k: { type: "integer", minimum: 1, maximum: 10 } },
    required: ["query"],
  },
};
const SYSTEM =
  "You answer questions using only the Owner's context. Call fetch_chunks to find relevant Chunks, then answer briefly. " +
  "If the Chunks don't answer the question, say so.";
const MAX_TOOL_QUERY = 1000;
const DEFAULT_K = 5;
const MAX_TOOL_K = 10;

export async function orchestrate(o: {
  inference: InferenceService;
  /** The Query's id, used as the inference session. */
  sessionId: string;
  /** The caller's turns (user/assistant), ending with a user turn. */
  conversation: ChatMessage[];
  cap: Tinybars;
  /** A Chunk fetch, already restricted to Slices the caller may read. */
  search: (query: string, k: number) => Promise<ChunkHit[]>;
}): Promise<Outcome> {
  const messages: ChatMessage[] = [{ role: "system", content: SYSTEM }, ...o.conversation];
  const question = o.conversation.at(-1)!.content;
  const steps: Step[] = [];
  const hits: ChunkHit[] = [];
  let charged = 0n;
  const partial = (): Outcome => ({ answer: null, partial: true, steps, charged: o.cap, hits });

  for (;;) {
    if (charged + INFERENCE_PRICE > o.cap) return partial();
    const result = await o.inference.step(o.sessionId, messages, [FETCH_TOOL]);
    charged += INFERENCE_PRICE;
    steps.push({ type: "inference", cost: String(INFERENCE_PRICE) });
    if ("message" in result) return { answer: result.message, partial: false, steps, charged, hits };

    if (charged + CHUNK_FETCH_PRICE > o.cap) return partial();
    const call = result.toolCall;
    const query = typeof call.arguments.query === "string" && call.arguments.query.trim() ? call.arguments.query.slice(0, MAX_TOOL_QUERY) : question;
    const k = Number.isInteger(call.arguments.k) ? Math.min(Math.max(call.arguments.k as number, 1), MAX_TOOL_K) : DEFAULT_K;
    const found = await o.search(query, k);
    charged += CHUNK_FETCH_PRICE;
    steps.push(chunkFetchStep(found));
    hits.push(...found);
    messages.push(
      { role: "assistant", content: "", toolCalls: [call] },
      { role: "tool", toolCallId: call.id, content: JSON.stringify(found.map(({ sliceId, text }) => ({ sliceId, text }))) },
    );
  }
}

/** A Chunk fetch Step, listing the Slices its Chunks came from. */
export const chunkFetchStep = (hits: ChunkHit[]): Step => ({ type: "chunk_fetch", cost: String(CHUNK_FETCH_PRICE), sliceIds: [...new Set(hits.map((h) => h.sliceId))] });
