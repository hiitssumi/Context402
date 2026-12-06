// Real ChunkService / InferenceService: HTTP clients for the Go services' internal API.
import type { ChatMessage, ChunkHit, ChunkService, InferenceService, StepResult, ToolSpec } from "./types.js";

class InternalClient {
  constructor(
    private baseUrl: string,
    private secret: string,
  ) {}

  async health(): Promise<boolean> {
    const res = await fetch(`${this.baseUrl}/health`, { signal: AbortSignal.timeout(3_000) }).catch(() => null);
    return res?.ok ?? false;
  }

  async post<T>(path: string, body: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-internal-secret": this.secret },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new Error(`${path} → ${res.status}: ${await res.text()}`);
    return (await res.json()) as T;
  }
}

export class HttpChunkService extends InternalClient implements ChunkService {
  index(sliceId: string, text: string) {
    return this.post<{ chunks: number }>("/internal/index", { sliceId, text });
  }

  async search(sliceIds: string[], query: string, k: number) {
    const { chunks } = await this.post<{ chunks: ChunkHit[] }>("/internal/search", { sliceIds, query, k });
    return chunks;
  }
}

export class HttpInferenceService extends InternalClient implements InferenceService {
  step(messages: ChatMessage[], tools: ToolSpec[]) {
    return this.post<StepResult>("/internal/step", { messages, tools });
  }
}
