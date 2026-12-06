# Todo

## #2 Walking skeleton (branch `ticket/2-walking-skeleton`)

Seams: Gateway public HTTP API (supertest + fakes), Go internal HTTP API (httptest + real Postgres/pgvector).

- [x] Gateway (TS, express): `createApp(deps)`, `GET /health`
- [x] Gateway adapter interfaces + in-memory fakes: Facilitator, HederaWriter, MirrorNode, EnsResolver, ChunkService, InferenceService
- [x] Gateway-seam test: health OK with fakes
- [x] Go module `services/`: shared-secret middleware on `/internal/*`
- [x] Chunk svc: `/health` pings Postgres + pgvector; `/internal/index`, `/internal/search` stubs behind secret
- [x] Inference svc: `/health`; `/internal/step` stub behind secret
- [x] Schema migrations (owners, slices, chunks, quotes, receipts, rejections) + Go migrator; idempotent on fresh DB
- [x] Go-seam tests: health vs real Postgres, secret rejection, fresh-DB migration
- [x] CI: GitHub Actions running both suites (pgvector service)
- [x] verify-backend, code-review, simplify, PR, merge, close #2

### Review (#2)
- All 5 ACs met; PR #19. Go seam: chunk/inference/migrations green vs pgvector; Gateway seam: 2 tests.
- Neon project `context402` (falling-firefly-91413203) created; schema migrated twice via pooler.
- Decisions: unsized `vector` until Q33 picks embeddings; chunk svc migrates on boot; forward-only migrator.
- Deferred: shared Go service mux; golang-migrate.

## #4 Paste import → indexed Slice (branch `ticket/4-paste-import`)

Seams: Go internal API (real Postgres), Gateway public API (fakes).

- [x] ADR 0004: Owner request signing (EIP-191 over `METHOD|path|sha256(body)|ts`, ±60s)
- [x] ADR 0005: Slices + Chunks stored only via Chunk service internal API
- [x] Go: Embedder interface + deterministic `hash` provider (config `EMBEDDINGS_PROVIDER`)
- [x] Go: split by heading (oversized sections split on paragraphs)
- [x] Go: `POST /internal/slices` (store Slice + Chunks), `GET`/`PATCH /internal/slices/{id}`, `POST /internal/search` restricted to sliceIds
- [x] Gateway: owner signature verification (viem), ENS owner lookup via EnsResolver
- [x] Gateway: `POST /v1/owners/:ens/slices` (paste), `PATCH /v1/slices/:id`; 400/401/403/404
- [x] verify-backend, code-review, simplify, PR, merge, close #4

### Review (#4)
- All 5 ACs met. Go seam: 9 chunk tests vs real pgvector; Gateway seam: 20 owner-route tests (22 total).
- ADR-0004 (EIP-191 signed Owner requests with explicit `x-c402-address`), ADR-0005 (Chunk svc owns Slice storage).
- Embeddings: `hash` provider only (Q33 open). Search with hash = lexical match.
- Deferred: shared Go HTTP helpers (move when Inference needs them, #8); zod; pgvector-go binary codec; clearing sourceUpdatedAt.

## Q33 embeddings via OpenCode Go (branch `q33-opencode-embeddings`)

- [x] Read OpenCode Go docs (endpoints, auth, terms)
- [x] Go seam tests: OpenAI-compatible embedder through `/internal/slices` + search; upstream failure → 502; config validation
- [x] `opencode` provider (batched, index-ordered, dim-checked), hash → 1536 dims
- [x] Migration 0002: `vector(1536)` + HNSW cosine index
- [x] ADR-0006
- [x] Live: real Go embeddings → local Postgres and Neon branch `verify-q33-embeddings`
- [x] code-review + simplify (one combined review pass), PR, merge

### Review (Q33 embeddings)
- Live: real `text-embedding-3-small` via Go key; queries with no word overlap hit the right section (plane tickets→Travel 0.55, food→Meals 0.42, login→Security 0.45). Neon branch `verify-q33-embeddings`: migrations 0001+0002, vector(1536), HNSW.
- Fixes from review: index-validated mapping, cancellation ≠ 502, 6 table-driven provider-failure cases, Gateway passes 502, `.env.example`s.
- Open: inference route (Go chat models are coding-agent-only); OpenCode ToS "own internal use" for product backend.
