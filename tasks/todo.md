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

## Q33 inference via OpenCode Go (branch `q33-opencode-inference`)

OpenCode confirmed (user email, 2026-12-06) Go subscription may serve this backend. Live probe: `deepseek-v4.1-flash` + `glm-5.3-flash` both do tool calls with `x-opencode-session`.

- [x] Shared `internal/httpjson` (decode/write) used by chunk + inference
- [x] Go seam tests: `/internal/step` → message | toolCall; OpenAI tool/replay mapping; session header; fallback model; 400s; 502s; config
- [x] Inference svc: OpenAI-compatible chat client, primary `deepseek-v4.1-flash`, fallback `glm-5.3-flash`
- [x] Gateway contract: `step(sessionId, messages, tools)`, toolCall `id`, replay fields
- [x] ADR-0007
- [x] Live: real step via Go key (tool call + answer)
- [x] code-review + simplify, PR, merge

### Review (Q33 inference)
- Live: real Go key → step 1 `fetch_chunks` tool call, step 2 grounded answer ("Economy only"); bogus primary → glm-5.3-flash fallback answered.
- Go seam: 8 inference tests (message, first tool call, OpenAI replay, fallback, 11 502 cases incl. no-fallback on 4xx, 8 400 cases, null args, config).
- Review fixes: no fallback on 4xx, null content on tool-call turns, blank reply/unoffered tool → 502, cancellation unanswered, tool-call + parameters validation, stale ADR-0006/lesson.
- Next: Gateway `/v1/query` loop (#8, blocked by #5 → B #3).

## #14 PDF import (branch `ticket/14-pdf-import`)

Seam: Gateway public API (supertest + fakes). Same route as paste: `POST /v1/owners/:ens/slices` with `pdf` (base64) instead of `text`, so EIP-191 signing (ADR-0004) is unchanged.

- [x] Skills: `verify-frontend` has no reputable source (only 1–2-install copies on skills.sh), so it's not installed and UI checks are done by hand in the built-in browser. `babysit-pr` installed from t3dotgg/tstack (2.1K installs).
- [x] Gateway-seam tests: PDF text → Slice (`source: "pdf"`, Owner tags/visibility/date); text + pdf both/neither → 400; non-PDF bytes → 400; corrupt PDF → 400; PDF with no text → 400; bad base64 → 400
- [x] `extractPdfText` (unpdf / pdfjs), size limit stays at the 5mb JSON limit
- [x] code-review, simplify, PR, merge, close #14

### Review (#14)
- Both ACs met: PDF text (all pages) → Slice with Owner tags/visibility/source date, `source: "pdf"`; non-PDF, corrupt/encrypted, image-only, bad base64, both/neither text+pdf → 400 with a clear message; oversized body → JSON 413. Gateway seam: 31 tests (8 new). Real macOS (cupsfilter) PDF extracts cleanly.
- API: `pdf` (base64) on the existing `POST /v1/owners/:ens/slices`, so ADR-0004 signing is unchanged. ~3.7MB PDF max (5mb JSON limit).
- Review fixes: header anywhere in first 1KB, line-wrapped base64, JSON 413, `SliceSource` union, only pdfjs parse/password errors → 400 (others 500), `ImportError` → 400 in the shared error handler, pdfjs teardown.
- Skipped: importer registry (wait for Notion/Drive), worker thread for parsing (Owner-signed only; MVP), `data:` URL prefix.
- #3 skipped → needs-info (no funded `SEPOLIA_PRIVATE_KEY`; owning wallet is the user's call).

## #15 Notion import (branch `ticket/15-notion-import`)

Seams: Gateway public API (supertest + fakes), Go internal API (CI only: no Go/Postgres on this machine, and installs are limited to skills).

- [x] ADR-0008: Notion token encrypted by the Gateway (AES-256-GCM, `SECRETS_KEY`), Chunk service stores ciphertext only
- [x] Gateway-seam tests: `PUT /v1/owners/:ens/notion` (token checked with Notion, stored sealed, 204, never echoed); `GET /v1/owners/:ens/notion/pages`; `POST /v1/owners/:ens/import/notion` → one Slice per page, `source: "notion"`, `sourceUrl` = page URL, source date = Owner's or page's last edit; 400 no token / bad pageIds / empty page; 403 stranger; no API returns the token
- [x] Gateway: `SecretBox` (AES-256-GCM), `Notion` adapter (fake + `@notionhq/client`, page content via Notion's `pages.retrieveMarkdown`), ChunkService owner-token calls
- [x] Go: migration 0003 (`slices.source_url`, `owners.notion_token_ciphertext`), `sourceUrl` on Slices, `PUT`/`GET /internal/owners/{ens}/notion-token`; Go-seam tests
- [x] code-review, simplify, PR, merge, close #15

### Review (#15)
- Both ACs met: selected Notion pages → one Slice each, `source: "notion"`, `sourceUrl` = page URL, source date = Owner's or the page's last edit. Token checked with Notion, sealed with AES-256-GCM in the Gateway (ADR-0008); no public API returns the token or its ciphertext (only the internal Gateway↔Chunk call carries ciphertext).
- Routes: `PUT /v1/owners/:ens/notion`, `GET /v1/owners/:ens/notion/pages`, `POST /v1/owners/:ens/import/notion`. Gateway: 54 tests (23 new). Go: migration 0003 + token/sourceUrl tests, verified in CI only (no Go locally).
- Review fixes: pages fetched one at a time (Notion rate limit), unreadable sealed token → 400 "reconnect Notion", malformed page id = not shared, GCM tag length pinned, shared Owner Slice defaults.
- Known limits: a storage failure part-way through an import keeps earlier Slices; re-importing a page makes a new Slice (no update-in-place); Notion's markdown API refuses truncated (huge) pages.
- Not live-tested against real Notion (no integration token here); the adapter's mapping is unit-tested with a stubbed client.
- Skipped from simplify: generic credentials table / typed provider errors / shared importer (Drive needs no token), Notion client reuse, concurrent Slice creation.

## #16 Drive import (branch `ticket/16-drive-import`)

Seam: Gateway public API (supertest + fakes). No Go change (Slice `sourceUrl` exists since #15).

- [x] Gateway-seam tests: `POST /v1/owners/:ens/import/drive` `{link, title?, tags?, visibility?, sourceUpdatedAt?}` → Doc / text / PDF become one Slice (`source: "drive"`, `sourceUrl` = link); private link, unsupported type, bad link, empty file → 400; 403 stranger
- [x] Real `Drive` adapter: file id from the link only (no arbitrary URLs fetched); Docs → `export?format=txt`, files → `uc?export=download`; login redirect / HTML instead of file → "link is not shared with anyone with the link"; 10MB cap. Unit tests with stubbed fetch
- [x] `extractPdfText` split so PDF bytes (not just base64) can be extracted
- [x] code-review, simplify, PR, merge, close #16

### Review (#16)
- Both ACs met: anyone-with-link Google Docs (exported as text, BOM stripped), text files and PDFs become one Slice (`source: "drive"`, canonical `sourceUrl`); private links → 400 "not shared with anyone with the link". Gateway: 72 tests (18 new).
- SSRF: only Google URLs built from the file id are fetched; redirects are followed by hand and every hop must stay on `*.google.com` / `*.googleusercontent.com` (sign-in redirect = private).
- Review fixes: streamed 10MB cap (no content-length needed), native Doc via drive.google.com link falls back to export, virus-scan page → own message, octet-stream → type from extension, `/document/u/0/d/` links, canonical sourceUrl, `content-disposition` package for file names, bodies cancelled on every path.
- Live: real Google answers for missing/private files and Docs are reported as "not shared". Not live-tested with a public file (no known public link here).
- Skipped: export-first order for Drive links (uploaded files are the common case), charset-aware decoding (UTF-8 assumed).

## #3 ENS root and demo Owner on Sepolia (branch `ticket/3-ens-root-demo-owner`)

Seam: the `chain/` scripts (no Gateway route). Context7 isn't available in this session, so ensjs 5.4.0's own docs and types were used instead (user OK'd, 2026-12-06).

- [x] ADR-0009: ENSv2 layout (one shared PermissionedResolver, a UserRegistry per name that has children, demo Owner held by the builders' wallet)
- [x] `chain/` package: config (`ENS_ROOT` is the only name in config), demo Owner data labelled as demo
- [x] Tests first: record planner (root / Owner / Member text records, Roles JSON + Roster checks) and read-back (members found from `context402-members`, problems reported) with a fake reader
- [x] Publish script (ensjs v2): deploy resolver + subregistries, mint test USDC → commit → wait 65s → approve USDC → register, create subnames, set records. Re-runnable (deploy addresses saved in `chain/deployments/sepolia.json`)
- [x] Run on Sepolia (2026-12-06): root registered, 3 subnames, 16 records; re-runs are no-ops
- [ ] Read-back from Sepolia, proof in PR, code-review, simplify, merge, close #3

### Review (#3)
- All ACs met, live on Sepolia: `context402.eth` (agent-context, agent-endpoint[web]/[mcp]), `demo.context402.eth` (context402-roles JSON, context402-members, context402-payout), `employee`/`intern` Member names (hedera-account, context402-role); demo names carry `description: Demo data: …`. `npm run read-back` prints them all from Sepolia; `ENS_ROOT` is the only name in config, Members are found from the chain.
- Contracts: shared PermissionedResolver `0x0e3223253Aa0A55755324bD7A41565eC2B0b38b0`, UserRegistry for the root `0xC6c23760873762073dABa3Dd5E3d8846f7DBe8A7` and for demo `0x75c6F44260D61F513203e64BD3D8fA5c037fD5C3` (ADR-0009). Fee paid in minted ENS test USDC; gas ~0.00001 ETH.
- Review fixes: placeholder accounts (`0.0.0`) listed by read-back, registries read from the chain for existing names, a transferred Owner is skipped on re-run, consistent env fallbacks, `PUBLIC_BASE_URL`, no Avoid-words on chain, `.eth` registry lookup fixed (lesson added).
- Simplify: shared name helpers and key lists, ensjs `isNullUniversalResolverError`/`getNameType` instead of regexes, records written per Owner (no suffix matching), approve before the commitment wait, deployments file written only on change.
- Skipped: leaving placeholder accounts unset (AC wants Member names to carry hedera-account), parallel reads/writes (seconds at 4 names), ENS normalisation of labels (the stricter LABEL rule stays).
- Open: real Hedera testnet accounts for the demo payout/Members (set `DEMO_*_ACCOUNT`, re-run publish); real endpoint URLs once the Gateway is deployed; `demo` is held by the builders' wallet, not an Owner wallet.

## #5 Signed request, Access Check from ENS, catalog (branch `ticket/5-access-check`)

- [x] ADR-0010 Hedera request signing (ED25519/ECDSA via mirror-node key; canonical string = ADR-0004 format)
- [x] Gateway seam tests first (fakes): sig ok/bad/stale/unknown account; role only from Roster; Outside Agent sees Published only; role tags; 403 + HCS rejection link, no payment; catalog
- [x] Roster from ENS (60s cache): members → member names → role → tags
- [x] Chunk svc `GET /internal/owners/{ens}/slices` (+ Go seam test)
- [x] `GET /v1/owners/:ens/catalog` (sig optional); Access Check on `POST /v1/chunks` (403 path; allowed path → #6)
- [x] Real adapters: EnsResolver (viem, UniversalResolver v2), MirrorNode (REST), HederaWriter.submitMessage (@hashgraph/sdk) for rejections
- [x] verify-backend live vs Sepolia + Hedera testnet; code-review, simplify, PR, merge
- [x] Hedera demo accounts script (`chain npm run hedera:demo` → `.env.demo`, read by publish)

### Review (#5)
- All 6 ACs met. Live: test root `demo.c402test.eth` (separate wallet; real `context402.eth` still has `0.0.0` accounts until its wallet re-runs publish with `.env.demo`), Hedera employee 0.0.11761655 (ED25519), intern 0.0.11761656 (ECDSA), payout 0.0.11761657, topic 0.0.11761658. Unsigned/outsider → Published only; employee → handbook+ops+published; intern → handbook+published; bad sig 401; intern on board → 403 + HCS msg (mirror: CONSENSUSSUBMITMESSAGE SUCCESS) + HashScan tx link; bad sliceIds 400; allowed → 501 (#6).
- Tests: 105 Gateway, Go chunk/inference/migrations green.
- Review fixes: replayed signed request → 401 (HCS spend), sliceIds ≤50 UUIDs (public topic), catalog returns listing fields only (no sourceUrl), Roster cache ≤1000 Owners, ≤100 Members read, mirror cache ≤10k, HashScan link = `/transaction/<mirror tx id>` (no per-message page), ADR renumbered 0010.
- Skipped: rate limiting (deploy #7), rejections DB row (with #6 receipts), shared replay guard for Owner routes (idempotent writes, ADR-0004), adapters throwing UpstreamError themselves, shared key parser across chain/gateway packages.

## #6 Paid Chunk query (branch `ticket/6-paid-chunks`)

x402 v2 via Blocky402 testnet (`https://api.testnet.blocky402.com`, fee payer from /supported), `@x402/core` + `@x402/hedera` 2.32.0. Per-request amount → 402 built by hand (core server + facilitator client), not middleware.

- [x] ADR-0011: Capped Quote = x402 `exact` requirements built per request; quotes in Gateway memory (120s, single use, bound to account + body hash); verify → Chunk search → settle → HCS Receipt; payTo = Gateway account
- [x] Facilitator adapter: `requirements(amount, extra)`, `verify`, `settle` (payer + mirror-form tx id); fake
- [x] Seam tests first: 402 quote (tinybars, 120s, account), paid → chunks + citations + Receipt payload + HashScan links, expiry, other-account quote, payer ≠ signer, reuse, body change, bad header 400, Access Check before payment, settle failure, HCS failure
- [x] `POST /v1/chunks` paid path; Chunk fetch = 0.01 ℏ (1_000_000 tinybars)
- [x] Real adapter (x402ResourceServer + HTTPFacilitatorClient + ExactHederaScheme), wired in main
- [x] Smoke script (`npm run smoke`, real keys): ENS → endpoint → signed query → 402 → pay → Chunks + Receipt; intern → 403, no payment
- [x] verify-backend live, code-review, simplify, PR, merge

### Review (#6)
- ACs met except the smoke's real-name run: ran on test root `demo.c402test.eth` with `GATEWAY_URL` (Gateway not deployed until #7; real `demo.context402.eth` still has `0.0.0` accounts). Live twice: 402 (1,000,000 tinybars → Gateway 0.0.8260226, 120s) → Blocky402 settle (employee −0.01ℏ, Gateway +0.01ℏ, fee by Blocky fee payer 0.0.7162784) → Chunks + citations → Receipt on HCS; intern → 403 + rejection, no 402.
- Tests: 118 Gateway (13 paid-chunk seam tests).
- Review fixes: settle error logged for reconciliation + 502; hits outside readable Slices dropped before settle; quote book ≤10k; quote checks moved into `quotes.take`; replay key includes payment header hash (paid retry in same second isn't a replay); ADR-0010/0011 notes (cap = price for Chunk query, single instance).
- Simplify: shared `publish`/`hashscan` helpers, `sha256hex` from signing.ts. Skipped: TTL constant shared with adapter, settlement service, smoke/test signing helper shared, prewarming /supported.

## #8 Orchestrated query (branch `ticket/8-orchestrated-query`, stacked on #6)

- [x] Shared x402 helper `paid(...)` (quote/verify/payer/work/settle) used by `/v1/chunks` and `/v1/query`
- [x] Seam tests first: 402 cap = maxSteps × 0.05 ℏ (default 10, 1..20); loop meters inference 0.05 ℏ + fetch_chunks 0.01 ℏ; fetches only readable Slices; Refund = cap − charged via HederaWriter.transfer; 0 / < 0.001 ℏ skipped + stated; cap hit → partial, full cap, no Refund; Receipt lists Steps + Refund tx; inference failure → nothing settled; Refund failure still answers
- [x] `orchestrate()` loop (session id = quote id), `POST /v1/query`
- [x] Real `SdkHederaWriter.transfer` (HBAR from Gateway account)
- [x] Live: real Inference svc (OpenCode Go) + Blocky402 + Refund on testnet; smoke covers `/v1/query`
- [x] ADR-0012 (partial = no answer text, Steps order, Refund after settle); code-review, simplify, PR after #28

### Review (#8)
- All 6 ACs met. Live (testnet, real OpenCode model): /v1/query maxSteps 4 → 402 cap 20,000,000 → Blocky402 settle → inference → chunk_fetch → inference, answer "20 days…", charged 11,000,000, Refund 9,000,000 (employee +0.09 ℏ, Gateway paid ~0.002 ℏ fee, memo `Context402 Refund <quoteId>`) → Receipt with Steps, Refund tx, partial false. Smoke now covers /v1/chunks, /v1/query and the intern 403.
- Tests: 127 Gateway (8 query seam tests); shared `test/caller-world.ts`.
- Review fixes: partial returns its fetched Chunks; Step `sliceIds` = Slices its Chunks came from; "Chunks" not "passages" in prompts; model query capped; Refund in payment.ts; shared readable-Slice search in `check`; one Receipt shape (Chunk query: refund null, partial false); ADR-0012 notes (txId naming, Refund timeout → check mirror before resending, maxSteps ≤ 20).
- Skipped: Refund field rename to plan's `tx` (API uses `txId` everywhere), typed request parsing, citation map dedupe.

## #9 Owner payout + Qualifying Revenue (branch `ticket/9-owner-payout`)

- [x] Seam tests first: 50% to `context402-payout` on Outside Agent Published queries; none on Private or Member queries; after Refund on /v1/query; skipped (no payout account); failed transfer; qualifying flags (builder, builder-funded, Gateway refunds don't taint)
- [x] Roster reads `context402-payout`; `payout()` in payment.ts; `qualifyingCheck` (mirror credit history, cached)
- [x] MirrorNode `receivedHbarFrom` (paged, bounded) + contract tests
- [x] `BUILDER_ACCOUNTS` config; ADR-0013
- [x] Live: separate test Gateway account 0.0.11762141 (topic 0.0.11762143), Outside Agent 0.0.11762142; smoke step 4 (payout on mirror + Receipt on HCS)
- [x] code-review, simplify, PR, merge

### Review (#9)
- All 4 ACs met. Live (testnet): Outside Agent 0.0.11762142 → Chunk query on Published "Pricing" → payout 500,000 tinybars to Owner's 0.0.11761657 (mirror SUCCESS) → Receipt on HCS with payout tx + `qualifying: false` (funded by the operator, a builder). Smoke covers employee Chunk + orchestrated query (Refund), intern 403, outsider payout; survived 5 min of mirror lag (poll raised to 3 min).
- Found live: the employee's query read a Published Slice and paid the Owner → payout is for Outside Agents only (plan line 17; Members pay from the Owner's own Budget Wallets). Test added first.
- Tests: 139 Gateway (10 payout/qualifying seam, 2 mirror contract).
- Review fixes: no "clean" cache (mirror lag would hide fresh funding), funded set bounded, ADR-0013 notes (payout reading, failed payout recovery, fee-payer false positive).
- Simplify: Refund + payout share one `Transfer` type and `send()`. Skipped: caching clean payers (deliberately removed), bounded-collection helper, folding ownerShare into writeReceipt, building qualifyingCheck in createApp.

## #10 Query Quota (branch `ticket/10-query-quota`, stacked on #9)

- [x] Seam tests first: over quota → 403 + HCS, no quote; unpaid/expired/unsettled don't count; no quota = unlimited; new UTC day; /v1/query counts
- [x] Role `quota` parsed from `context402-roles`; `quotaBook` (per Member per Owner per UTC day); check in Access Check; count after settlement
- [x] ADR-0014
- [x] Live: test root intern quota set to 1 → paid query 200, next → 403 + HCS rejection; restored to 20
- [x] code-review, simplify, PR after #30

### Review (#10)
- All 3 ACs met; live on test root (quota 1 → 200 then 403 + HCS rejection, restored to 20).
- Tests: 146 Gateway (7 quota).
- Review/simplify: GLOSSARY Query Quota now says per Member per UTC day, paid only; quota as numeric string accepted, other invalid values warned; `countPaid` as plain if; key built once. Skipped: separate quota rejection ordering vs Slice check (quota reason wins), `{day, used}` object refactor.

## #11 Direct Inference API (branch `ticket/11-direct-inference`, stacked on #10)

- [x] Seam tests first: quote = maxSteps × 0.05 ℏ; caller conversation sent after the Gateway system prompt; metered + Refund + Receipt (query = last user turn); readable Slices only; 400 for bad conversations (no system turns); Access Check first
- [x] `POST /v1/inference` + `/v1/query` share one `orchestrated()` handler; orchestrate takes a conversation
- [x] Fake inference records message snapshots (was a live reference)
- [x] Live: smoke step 2b (real model over a 3-turn conversation, Refund, Receipt)
- [x] code-review, simplify, PR after #31

### Review (#11)
- Both ACs met; live smoke step 2b (real model over a 3-turn conversation, Refund 9,000,000, Receipt).
- Tests: 151+ Gateway (5 inference, more 400 cases).
- Review/simplify: quote description back to "query"/"inference" (not the path); shared `parseOwner`/`checkText`/`parseMaxSteps`; `parseTurns` with specific errors; `/v1/query` parses straight into a one-turn conversation; ADR-0012 notes forged assistant turns only steer the caller's own session.

## #12 Ledger API + public ledger page (branch `ticket/12-ledger`, stacked on #11)

- [x] MirrorNode: `topicMessages(topicId, limit)`, `accountTransactions(account, sinceTs)` (+ fakes, contract tests)
- [x] Seam tests (written after the code this time; mutation-checked): rows = HCS Receipts joined to mirror txs; revenue only for settlements found SUCCESS crediting the Gateway the quoted price; qualifying vs not split (Receipt flag AND fresh check: builders never qualifying); Refund/payout totals from SUCCESS txs; network fees = Gateway-paid tx fees; HashScan links; page renders totals + links (escaped)
- [x] `ledger.ts` + `GET /v1/ledger` (30s cache) + server-rendered `GET /ledger`
- [x] Live vs testnet topic 0.0.11762143: 12 Receipts verified, all non-qualifying (builder-funded), page renders; ADR-0015
- [x] code-review, simplify, PR after #32

### Review (#12)
- All 4 ACs met. Live (testnet topic 0.0.11762143): 12 Receipts verified, 4 Refunds + 6 payouts matched to the Gateway's real debits (amount + fee), all revenue non-qualifying (builder-funded payers), page 200 with HashScan links.
- Tests: 161 Gateway (8 ledger, 2 mirror contract); ledger tests mutation-checked.
- Review fixes: settlement counted once + must be paid by the Receipt's payer; Refund/payout amounts verified against the Gateway's debit; revenue = price − sent Refund; malformed Receipts skipped; qualifying checks in parallel per payer; failed build never wipes a newer cache entry; `hashscan` in its own module.
- Skipped: per-row links for network fees, receipts table (later), ledger paging beyond 100 messages.

## #13 part 1 Owner dashboard (Slices) (branch `ticket/13-dashboard-slices`)

Seams: Gateway public HTTP API (supertest + fakes); web signing module contract-tested against the Gateway's own verifier.

- [x] Gateway-seam tests first: `GET /v1/owners/:ens/slices` lists all of the Owner's Slices (Private + Published) with listing fields only; another Owner's Slices excluded; empty list; normalized ENS; stranger → 403, unsigned → 401, bad ENS → 400
- [x] `GET /v1/owners/:ens/slices` (same `requireEvmSignature` + ENS-holder check as the other Owner routes)
- [x] CORS for the browser SPA (`CORS_ORIGIN`, default `*`, preflight without a signature) — required for direct Gateway calls (ADR-0017)
- [x] `web/`: Vite + React + TypeScript SPA, pinned versions; injected wallet (Sepolia), ENS normalization, Slice list, paste upload, inline tags/visibility/source-date edits, 400/401/403 hints, light/dark + phone width
- [x] `web/src/signing.ts` builds ADR-0004's canonical string and headers; `web/test/gateway-contract.test.ts` imports the Gateway's `canonicalRequest` and pins the same vectors (fixed literal too); web tests cover canonical/byte-identity/error mapping
- [x] CI `web` job: `npm ci`, typecheck, test, build
- [x] ADR-0017: SPA calling the Gateway directly, signed by the Owner wallet, no server session

### Review (#13 part 1)
- Part 1 criteria met: wallet connects → enters an ENS name → `GET /v1/owners/:ens/slices` returns only that Owner's Slices (Private and Published); paste upload and inline tags/visibility/source-date edits use the existing signed Owner routes.
- Tests after the fixes below: Gateway 176 (7 CORS, owner-list CORS still covered); web 49 (signing, Gateway contract, API error mapping, dates, draft diff, wallet events, URL safety).
- `viem 2.58.10` was requested by the ticket but is newer than the 2-week rule (published 2026-12-04, matching `gateway`'s range); all other versions were published before 2026-11-22. `react`/`react-dom` 19.1.10 checked: published 2026-10-14 (≥2 weeks before 2026-12-06), kept pinned.
- Unverified here: a real browser wallet and the UI end-to-end (no desktop browser attached in this session; the Gateway→route flows are covered by supertest, the signer by the contract test). No live Gateway/Sepolia run.
- Part 2 (Roles/Roster editor, ENS writes, onboarding) not started.

### Review fixes (#13 part 1, second pass)
- Source dates: inline edits send only fields whose draft differs from the Slice. The date is compared as the `datetime-local` text, so an untouched seconds-precision timestamp (e.g. Notion `lastEditedTime`) is never rounded to the minute or shifted through the browser timezone; no change = no API call. Tests cover non-minute-aligned values.
- Wallet events: `accountsChanged`/`chainChanged` rebuild the signer for the current account/chain (or disconnect when no account), update the wrong-chain banner, and clear Owner-specific state; the watcher unsubscribes on disconnect and unmount.
- CORS is scoped to `/v1/owners/...` and `/v1/slices/...` only: `Vary: Origin`, `Access-Control-Max-Age: 600`, unsigned preflight 204; paid x402 routes and `/ledger` get no CORS headers. `.env.example` comment now says no cookies, every request carries its own signature.
- Source link is a link only for `http:`/`https:` URLs (parsed with `new URL`, rendered with `rel="noopener noreferrer"`); anything else is plain text.
- Gateway test no longer imports `web/`: the canonical contract test moved to `web/test/gateway-contract.test.ts` (imports the Gateway's `canonicalRequest`, plus a fixed literal vector), so the Gateway CI job does not install `web`.
- `web/App.tsx` split into `OwnerForm`, `UploadForm`, and `SliceCard` (owning its draft state), with `patch.ts`/`url.ts`/`format.ts`; the stale `{ ...draft, tags }` closure and the shared `drafts` map are gone.

## #13 part 2 Roles/Roster editor + onboarding (branch `ticket/13-roster-editor`)

- [x] Pure `web/src/roster.ts`: parse `context402-roles`/`context402-members`/Member names, validate like the Gateway (labels, accounts, existing Role, whole-number quota ≥ 0), canonical Role JSON and sorted Member list, minimal write plan (only changed records; removed Members leave their names), `saveRoster` seam with a mocked writer.
- [x] `web/src/roster-chain.ts`: viem/ensjs ENSv2 reads (`getEnsText`, `getOwner`) and Owner-wallet writes (`setRecords`, `createSubname`), one tx per changed name, pending → confirmed callback for Etherscan links.
- [x] `web/src/RosterEditor.tsx`: add/rename/remove Roles and their tags/quota; add/remove Members; role dropdowns; save with tx list; onboarding hint when the wallet does not hold the entered name.
- [x] `chain/src/onboard.ts` + `scripts/onboard.ts` + `npm run onboard -- <label> <ownerAddress>`: create `<label>.<root>` with its own UserRegistry, default records (no demo description), resolver `ROLE_SET_TEXT`, UserRegistry-root `ROLE_REGISTRAR`, then `unsafeTransfer` the current token id to the Owner. Idempotent; refuses another wallet's name.
- [x] Gateway test: a Member removed from `context402-members` loses access after the 60s Roster cache (no production behaviour change).
- [x] ADR-0018; README onboarding section; `VITE_ENS_ROOT`.
- [x] `web`: 75 tests (26 new roster/plan/save), typecheck, build; `chain`: 20 tests (9 new onboarding), typecheck; `gateway`: 181 tests.
- [ ] Live verification (reviewer): real Owner wallet signing Sepolia writes, and a real `npm run onboard` against `context402.eth`.

### Review (#13 part 2)
- PR #37. `web` 75 tests, `chain` 20, `gateway` 181; all CI jobs green.
- Review fix: the onboarding hint was duplicated in `App.tsx` and `RosterEditor.tsx`; it is now one `onboardingHint` in `roster.ts`.
- The review checked the plan/record compatibility with `gateway/src/roster.ts`, the ensjs ABI for `unsafeTransfer`, and idempotent retries after a partial write (create skips an existing name, records are re-sent).
- Still open: live Owner-wallet ENS writes and a real onboarding run; #13 stays open until the builders do both.
## #17 MCP server (branch `ticket/17-mcp-server`)

Seam: tool handlers against a local `node:http` fake Gateway + fake ENS lookup (no network, no x402, no HBAR).

- [x] `mcp/` package (ESM): `@modelcontextprotocol/sdk` 1.32.2 (published 2026-10-23), viem 2.58.4, x402 2.32.0, Hedera SDKs; `start` / `test` / `typecheck`
- [x] Tests first: `agent-endpoint[mcp]` discovery (+ missing-record error), signatures verify with the account's public key over ADR-0004's canonical string, catalog mapping, 402 → pay → identical body retry, quote above `MAX_QUOTE_HBAR` refused, 403 reason + HashScan link with no payment, Receipt decode + HashScan link, config parsing
- [x] Core logic in plain functions with injected base URL, ENS lookup, signer, payer, fetch and clock; `src/server.ts` only wires the three MCP tools over stdio
- [x] Real payer: `x402HTTPClient` + `ExactHederaScheme` from the Budget Wallet, same approach as `gateway/scripts/smoke-testnet.ts`
- [x] ADR-0016 (local stdio, key stays local, ENS discovery, quote ceiling), `mcp/README.md` (Claude Desktop/Code config with placeholders), CI `mcp` job
- [x] `npm run typecheck` + tests green in `mcp/`; Gateway suite still green; stdio boot lists all three tools

### Review (#17)
- All 3 ACs met: tools `list_slices`, `query_context`, `get_receipt`; every Gateway request signed with the Budget Wallet and its 402 Capped Quote paid from it (refused above `MAX_QUOTE_HBAR`); the Gateway origin comes only from the Owner's `agent-endpoint[mcp]` record (or the local-dev `GATEWAY_URL`).
- Tests: MCP suite over a fake Gateway + fake mirror (no network); real key generated per test, requests verified with its public key. After the `main` merge: 37 MCP, 180 Gateway, 48 web.
- Review fixes:
  - Chunked Receipts: when `chunk_info.total > 1`, fetch the neighbours, keep the same initial transaction id, order by `chunk_info.number`, concatenate, then parse (tests for the first and last chunk); mirror 404s retried 4× with a short delay for lag.
  - Spend ceiling on the signed payload (`payload.accepted.amount`, native `0.0.0` on `hedera:testnet` only), not on `accepts[0]`; the same ceiling is the x402 client's atomic `maxAmountPerPayment`. Real payer path tested with an injected `createPaymentPayload` that returns a different amount.
  - Every fetch bounded: Gateway 15s (paid retry 60s), mirror 15s, ENS viem transport 15s. A failed/timed-out paid retry says the payment may have settled and gives the quote id + where to check.
  - `settlement` (txId + HashScan link) passed through in `query_context`.
  - ENS-derived endpoints must be `https:`; `http:` only for a `localhost`/`127.0.0.1` `GATEWAY_URL`.
  - Startup key↔account check against `GET /accounts/{id}` (`PublicKey.toStringRaw()`); unknown account and mismatch both fail clearly.
  - Canonical signing vectors asserted in `mcp/test/canonical.test.ts`, `gateway/test/canonical-vector.test.ts` and `web/test/gateway-contract.test.ts` (the same literal vectors in all three).
  - Every `mcp/package.json` version exact and published ≤ 2026-11-22 (`viem` 2.58.4, `vitest` 5.1.1, `@types/node` 22.20.5; `@hashgraph/sdk` 2.81.0 matches the Gateway lock); lockfile regenerated.
  - SDK in-memory transport test: `listTools` returns the three tools, a failing tool is `isError: true` with its message.
  - Cleanups: dropped `Quote.payTo`; `error instanceof Error`; required `visibility`/`sourceUpdatedAt`; the `maxSteps` description no longer hard-codes 0.05 ℏ; payer comment (mirrors smoke script, why two Hedera SDKs); HashScan network from `HASHSCAN_NETWORK` (default `testnet`).
- Mutation-checked: breaking the ceiling comparison fails the payer test; breaking the GET signing path fails the catalog test.
- Verified: a real MCP client over stdio lists `["list_slices","query_context","get_receipt"]`.
- Not live-tested against Sepolia/testnet (no funded Member key in this session); the real x402 payer path mirrors the passing smoke script's code.
- Open: Owner ENS records currently advertise the root `context402.eth`; an Owner needs `agent-endpoint[mcp]` under its own name for the server to start.

### Merge `main` (#17)
- Merged `origin/main` (PR #34 dashboard, PR #35 README) without force-push. Conflicts: `gateway/test/canonical-vector.test.ts` (add/add) kept main's multi-vector file, shared with `web/test/gateway-contract.test.ts`; `mcp/test/canonical.test.ts` replaced its single vector with the same three literal vectors, so Gateway, web and MCP pin one set. `tasks/todo.md` and `.github/workflows/ci.yml` kept both sides (CI now has `gateway`, `chain`, `web`, `mcp`, `services`). The branch's single-vector Gateway copy is dropped.
- README gained an MCP server section (stdio, Budget Wallet signs and pays, `agent-endpoint[mcp]` discovery over https, three tools, env vars, `MAX_QUOTE_HBAR`, client setup pointer, `mcp/` layout, ADR-0016, live-testing limit); `docs/ai-use.md` credits DeepSeek V4.1 Flash (OpenCode Go) with #17 and points at `mcp/README.md`.
- Verified: `mcp` typecheck + 37 tests, `gateway` typecheck + 180 tests, `web` typecheck + 48 tests.

## #18 README + AI-use docs (branch `ticket/18-readme`)

Documentation only; no code or behaviour changes.

Merged `origin/main` (PR #34): README documents the `web/` Owner dashboard and how to run it, `GET /v1/owners/:ens/slices`, `CORS_ORIGIN`, ADR-0017 and the `web/` repo layout; the "no dashboard" claims and the MCP mention are gone. `docs/ai-use.md` drops the MCP server claim.

- [x] README: what it is, testnet-only warning, flow, Mermaid architecture, ENS records
- [x] README: economic model from code/ADRs (Step prices, Capped Quote, Refund, cap hit, Owner payout, Qualifying Revenue, Query Quota, who pays network fees)
- [x] README: honest off-chain costs (OpenCode Go inference/embeddings, Neon, hosting) and what is/isn't metered
- [x] README: API reference, setup per package, tests, smoke script, chain demo scripts
- [x] README: verify section with HashScan topic/account links; `/ledger`
- [x] README: repo layout, ADR index, status/limits (single Gateway instance, in-memory quotes/quota, deploy pending, placeholder accounts)
- [x] `docs/ai-use.md`: tools/models, work organisation, prompts/specs in repo, product LLM use, honest limits
- [x] Relative-link check; facts checked against `context402-plan.md`, `GLOSSARY.md`, ADRs, `tasks/todo.md` and code
- [x] Commit + push `ticket/18-readme` (no PR per instruction)

### Review (#18)
- README now covers the acceptance criteria: setup, architecture, economic model, testnet-only, HashScan links. Off-chain LLM/embedding costs are disclosed as builder-paid and not in Step prices.
- `docs/ai-use.md` names Claude Code/Claude Opus 5.5 and OpenCode Go DeepSeek for implementation, plus the product's OpenCode Go inference/embeddings, and points at the real spec files.
- Live ids cited: topic `0.0.11762143`, Gateway `0.0.11762141`, Outside Agent `0.0.11762142`, payout `0.0.11761657`, Members `0.0.11761655`/`0.0.11761656`, Blocky402 fee payer `0.0.7162784`, test root `demo.c402test.eth`.
- Left out: hard-coded transaction links (no transaction ids in `tasks/todo.md`); the Gateway generates them in responses and on `/ledger`. No live public Gateway URL (deploy pending), and no mainnet claims.
- No tests run for this ticket (Markdown only); link check passed.
