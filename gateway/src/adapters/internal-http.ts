// Real ChunkService / InferenceService: HTTP clients for the Go services' internal API.
import type {
  ChatMessage,
  ChunkHit,
  ChunkService,
  InferenceService,
  NewSlice,
  Slice,
  SliceUpdate,
  StepResult,
  ToolSpec,
} from "./types.js";

/** A non-2xx, non-404 response from a Go service's internal API. */
export class InternalHttpError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string,
    path: string,
  ) {
    super(`${path} → ${status}: ${detail}`);
  }
}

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
    const out = await this.call<T>("POST", path, body);
    if (out === null) throw new Error(`${path} → 404`);
    return out;
  }

  /** Internal API call; resolves null on 404 or 204 (no content). */
  async call<T>(method: string, path: string, body?: unknown): Promise<T | null> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: { "content-type": "application/json", "x-internal-secret": this.secret },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new InternalHttpError(res.status, (await res.text()).trim(), path);
    if (res.status === 204) return null;
    return (await res.json()) as T;
  }
}

export class HttpChunkService extends InternalClient implements ChunkService {
  createSlice(slice: NewSlice) {
    return this.post<{ slice: Slice; chunks: number }>("/internal/slices", slice);
  }

  getSlice(id: string) {
    return this.call<Slice>("GET", `/internal/slices/${encodeURIComponent(id)}`);
  }

  async listSlices(owner: string) {
    const out = await this.call<{ slices: Slice[] }>("GET", `/internal/owners/${encodeURIComponent(owner)}/slices`);
    return out?.slices ?? [];
  }

  updateSlice(id: string, update: SliceUpdate) {
    return this.call<Slice>("PATCH", `/internal/slices/${encodeURIComponent(id)}`, update);
  }

  async search(sliceIds: string[], query: string, k: number) {
    const { chunks } = await this.post<{ chunks: ChunkHit[] }>("/internal/search", { sliceIds, query, k });
    return chunks;
  }

  async setNotionToken(owner: string, ciphertext: string) {
    await this.call("PUT", `/internal/owners/${encodeURIComponent(owner)}/notion-token`, { ciphertext });
  }

  async getNotionToken(owner: string) {
    const out = await this.call<{ ciphertext: string }>("GET", `/internal/owners/${encodeURIComponent(owner)}/notion-token`);
    return out?.ciphertext ?? null;
  }
}

export class HttpInferenceService extends InternalClient implements InferenceService {
  step(sessionId: string, messages: ChatMessage[], tools: ToolSpec[]) {
    return this.post<StepResult>("/internal/step", { sessionId, messages, tools });
  }
}
