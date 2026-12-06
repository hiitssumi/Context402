# Todo

## #2 Walking skeleton (branch `ticket/2-walking-skeleton`)

Seams: Gateway public HTTP API (supertest + fakes), Go internal HTTP API (httptest + real Postgres/pgvector).

- [ ] Gateway (TS, express): `createApp(deps)`, `GET /health`
- [ ] Gateway adapter interfaces + in-memory fakes: Facilitator, HederaWriter, MirrorNode, EnsResolver, ChunkService, InferenceService
- [ ] Gateway-seam test: health OK with fakes
- [ ] Go module `services/`: shared-secret middleware on `/internal/*`
- [ ] Chunk svc: `/health` pings Postgres + pgvector; `/internal/index`, `/internal/search` stubs behind secret
- [ ] Inference svc: `/health`; `/internal/step` stub behind secret
- [ ] Schema migrations (owners, slices, chunks, quotes, receipts, rejections) + Go migrator; idempotent on fresh DB
- [ ] Go-seam tests: health vs real Postgres, secret rejection, fresh-DB migration
- [ ] CI: GitHub Actions running both suites (pgvector service)
- [ ] verify-backend, code-review, simplify, PR, merge, close #2
