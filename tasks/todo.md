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
