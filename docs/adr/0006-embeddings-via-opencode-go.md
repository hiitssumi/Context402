# Embeddings via OpenCode Go, text-embedding-3-small, fixed at 1536 dims

The Chunk service embeds Chunks and queries with `text-embedding-3-small` through OpenCode Go's OpenAI-compatible endpoint (`POST https://opencode.ai/inference/go/openai/v1/embeddings`, `Authorization: Bearer <key>`). OpenCode's Go docs explicitly allow embedding models to be called from any client with a Go key, billed at list price ($0.02 / 1M input tokens) against the Go allowance. `chunks.embedding` is fixed at `vector(1536)` with an HNSW cosine index; 1536 fits pgvector's 2000-dim index limit, which ruled out larger models such as `qwen3-embedding-8b`. The offline `hash` provider stays for tests and local dev and also emits 1536 dims, so both providers share the column.

## Consequences

- Config: `EMBEDDINGS_PROVIDER=opencode`, `EMBEDDINGS_API_KEY` (Go key), optional `EMBEDDINGS_MODEL` / `EMBEDDINGS_BASE_URL`. Provider failures return 502 from the Chunk service.
- Changing the embedding model later means re-embedding every Chunk; vectors from different models must never share the column.
- Inference is **not** covered here: OpenCode Go's chat models are meant for coding-agent traffic and reject apps that don't send a coding-agent session ID, so the Inference service needs a different route (e.g. OpenCode pay-as-you-go) — open decision.
- OpenCode's Terms limit Services to "your own internal use, and not on behalf of or for the benefit of any third party"; whether a paid product backend fits needs OpenCode's confirmation (help@anoma.ly).
