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

- [ ] ADR 0004: Owner request signing (EIP-191 over `METHOD|path|sha256(body)|ts`, ±60s)
- [ ] ADR 0005: Slices + Chunks stored only via Chunk service internal API
- [ ] Go: Embedder interface + deterministic `hash` provider (config `EMBEDDINGS_PROVIDER`)
- [ ] Go: split by heading (oversized sections split on paragraphs)
- [ ] Go: `POST /internal/slices` (store Slice + Chunks), `GET`/`PATCH /internal/slices/{id}`, `POST /internal/search` restricted to sliceIds
- [ ] Gateway: owner signature verification (viem), ENS owner lookup via EnsResolver
- [ ] Gateway: `POST /v1/owners/:ens/slices` (paste), `PATCH /v1/slices/:id`; 400/401/403/404
- [ ] verify-backend, code-review, simplify, PR, merge, close #4
