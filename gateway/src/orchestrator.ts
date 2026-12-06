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
  description: "Search the Owner's context for passages relevant to a query. Returns passages with their Slice ids.",
  parameters: {
    type: "object",
    properties: { query: { type: "string" }, k: { type: "integer", minimum: 1, maximum: 10 } },
    required: ["query"],
  },
};
const SYSTEM =
  "You answer questions using only the Owner's context. Call fetch_chunks to find relevant passages, then answer briefly. " +
  "If the passages don't answer the question, say so.";

export async function orchestrate(o: {
  inference: InferenceService;
  /** The Query's id, used as the inference session. */
  sessionId: string;
  question: string;
  cap: Tinybars;
  /** Slices a Chunk fetch may search (those the caller may read). */
  sliceIds: string[];
  search: (sliceIds: string[], query: string, k: number) => Promise<ChunkHit[]>;
}): Promise<Outcome> {
  const messages: ChatMessage[] = [
    { role: "system", content: SYSTEM },
    { role: "user", content: o.question },
  ];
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
    const query = typeof call.arguments.query === "string" && call.arguments.query.trim() ? call.arguments.query : o.question;
    const k = Number.isInteger(call.arguments.k) ? Math.min(Math.max(call.arguments.k as number, 1), 10) : 5;
    const found = await o.search(o.sliceIds, query, k);
    charged += CHUNK_FETCH_PRICE;
    steps.push({ type: "chunk_fetch", cost: String(CHUNK_FETCH_PRICE), sliceIds: o.sliceIds });
    hits.push(...found);
    messages.push(
      { role: "assistant", content: "", toolCalls: [call] },
      { role: "tool", toolCallId: call.id, content: JSON.stringify(found.map(({ sliceId, text }) => ({ sliceId, text }))) },
    );
  }
}
