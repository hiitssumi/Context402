# Context402 — build plan

Written: Sun Dec 6, 2026, 07:05 IST (Asia/Calcutta). Supersedes the 02:50 IST draft.
Deadline: **Sun Dec 6, 2026, 22:30 IST** (official, no late entries). Target submit: **22:00 IST**.

Team (2, all accepted + staked):
- **Sachindra (A)**: TS Gateway (x402, Hedera, Receipts, Refunds, payouts, ledger) + Go Chunk and Inference services.
- **Teammate (B)**: ENS (names, Roles, Roster), web dashboard + import UI, ingestion (paste/PDF/Notion/Drive), MCP, deploy, README, video, forms. **Leads recruiting** Owners + payers.

**First goal: the whole application works end-to-end on testnet** (Hedera testnet + ENS on Sepolia) before polish or stretch. **Testnet only: no mainnet.**

Vocabulary: `GLOSSARY.md`. Lasting decisions: `docs/adr/0001` (access in server, Roster in ENS), `0002` (metered Steps, Capped Quote, Refund), `0003` (Go for Chunk/Inference).

---

## 1. Confirmed decisions

**Product**
1. Context402 = the context layer for x402. Owners (people or orgs) upload context; Members and Outside Agents pay per query; we sell the context engineering (chunking, retrieval, composition, access, provenance).
2. Personal and org use share one model. Default names `<owner>.context402.eth`; bring-your-own ENS name only after M3.
3. Owners store for free this weekend. Buyers pay per query. Orgs fund their own Members' Budget Wallets.

**Parties and access**
4. Owner defines its own Roles (name, Slice tags, optional Query Quota). No hard-coded Roles.
5. Member = any wallet with a Role (a person's or an agent's). Role comes only from the Roster, never the request.
6. Roles + Roster live in ENS, controlled by the Owner wallet. Server reads (60s cache) and enforces.
7. Access Check before any charge; rejected = free + recorded on HCS. Bloxchain dropped.
8. Outside Agents see only Published Slices; Private Slices are invisible to them.
9. Callers prove identity by signing the request with their Hedera key; payment must come from the same account.

**Money**
10. x402 via Blocky402 on Hedera testnet, paid in **HBAR**.
11. Metered Steps: Chunk fetch **0.01 ℏ**, inference step **0.05 ℏ**.
12. Capped Quote paid upfront (default 10 Steps = **0.5 ℏ**, buyer may lower), valid 120s, bound to buyer account. Unused value refunded on-chain (skip if < 0.001 ℏ). Hitting the cap = partial answer, no Refund.
13. Gateway pays the Owner **50%** of every paid Published Slice query, right after the Receipt. Private Slice queries pay no payout. Payouts are the Gateway's data cost.
14. Internal Gateway → Go calls are metered, never paid on-chain (no self-payment).
15. LLM + embeddings paid off-chain by us; disclosed in README. Not claimed as on-chain cost.
16. Qualifying Revenue excludes builder accounts (both of you, the Gateway, our test accounts) and anything they funded. We never fund buyers. Ledger checks this automatically.
17. Freshness is as asserted by the Owner; Receipts say so. Seeded demo data is labeled as demo data.

**Build**
18. TS Gateway + web + MCP; Go Chunk + Inference services on a private network with a shared-secret header.
19. Ingestion in TS (paste/markdown, PDF, Notion via integration token, Drive via shared link) → Slice → Go Chunk service splits, embeds, indexes.
20. Storage: Neon Postgres + pgvector.
21. Chains: Hedera testnet (money, Receipts, payouts); Sepolia (ENS only). **Testnet only; no mainnet, even if time remains.**
22. Prizes: Hedera Most Profitable (+ Smartest DeFi only if stretch ships), ENS. Third slot empty.
23. ENS root: `context402.eth` on Sepolia (fallback `context402-desk.eth`).
24. Stretch gate **Sun 17:00 IST**. Finalist: opt in.
25. **Open:** embedding + LLM providers (Sachindra to supply). Hedera answer on whether network fees count as compute (nice-to-have now).

---

## 2. Demo story

A pilot Owner (another hackathon team, TBD; seeded demo Owner as fallback) uploads its docs and Notion pages, defines its own Roles, and publishes its Roster under `pilot.context402.eth`. A Member's agent asks a question over MCP. It gets a Capped Quote of 0.5 ℏ, pays through Blocky402, and the Gateway runs Chunk fetches and inference Steps. The answer comes back with citations, a Refund of the unused value, and an HCS Receipt listing every Step. The intern Member's agent asks for board material, is rejected before any price, pays nothing, and the rejection is on HCS. An Outside Agent resolves `pilot.context402.eth`, reads the endpoint and catalog from ENS, buys a Published Slice query, and the Owner is paid its 50% share instantly. The ledger shows revenue (qualifying vs not), Refunds, Owner payouts, and network fees, all on HashScan. One line mentions the same model for a person's own agents.

---

## 3. Prize checklists

### Hedera Most Profitable Agent ($7,000)
| Requirement | How we meet it |
|---|---|
| Own Hedera account that earns + spends | Gateway account receives query payments; pays Owner payouts, Refunds, HCS fees |
| ≥1 payment received for work | Paid `/v1/query` via Blocky402 testnet |
| ≥1 real payment for own input | **Owner payouts = paid data input** to non-builder Owners; plus network fees |
| Ledger on HashScan | `/ledger` from Hedera mirror node; every row links HashScan |
| Non-builder revenue | Pilot Owner's Members + Outside Agents; builder-funded payers auto-flagged |
| README: setup, architecture, economic model | B writes; A writes economics |
| Demo shows earn + spend | Video beat 5 |
| Extra points chased | Other teams' agents paying; ledger summary posted to HCS. Skipped: mainnet (testnet only). Unless cheap: HCS-14 |

### ENS: AI agents with ENSv2 ($5,000)
| Requirement | How we meet it |
|---|---|
| ENS improves identity/discovery (not cosmetic) | Endpoints, catalog, Roles, and Roster all come from ENS; Owners control access by editing their names |
| Registered on Sepolia + resolves | `context402.eth` registered at M0 |
| No hard-coded values | Clients take only an ENS name; everything else resolved at runtime |
| Live demo link | Public deployed URL, kept alive after submission |

### Stretch: Hedera Smartest DeFi ($7,000)
Only after the 17:00 IST gate. Gateway treasury policy decides and executes one Hedera DeFi action (SaucerSwap testnet, unverified), decision logged on HCS. Not selected unless executed.

### ETHGlobal rules
Submit by 22:00 IST · Classic track, real commit history · 2–4 min human-voiced video, ≥720p · `docs/ai-use.md` + prompts in repo · Hedera + ENS selected.

---

## 4. Architecture

```
        Sepolia (ENS only)                                 Hedera testnet
 ┌────────────────────────────────┐        ┌───────────────────────────────────────────┐
 │ context402.eth                 │        │ Blocky402 facilitator (x402 settle, HBAR)  │
 │  <owner>.context402.eth        │        │ Gateway account: earn, Refund, payout      │
 │    roles, members, endpoints   │        │ HCS topic: Receipts + rejections           │
 │  <member>.<owner>...           │        │ Budget Wallets / Outside Agent wallets     │
 │    hedera-account, role        │        │ Owner payout accounts                      │
 └──────────────▲─────────────────┘        └───────────────────▲───────────────────────┘
                │ resolve (cached)                             │ pay / refund / payout / record
 Agents ─ENS─►  Gateway (TS, public) ◄────── x402 HTTP ────────┘
 (MCP / HTTP)   ├─ signed request → Access Check → Capped Quote (402) → pay
                ├─ orchestration loop: meters Steps, calls ──► Chunk svc (Go, private)
                │                                         └──► Inference svc (Go, private)
                ├─ ingestion: paste / PDF / Notion / Drive → Slices
                ├─ Receipts, Refunds, payouts, ledger
                └─ Neon Postgres + pgvector  ◄── shared with Chunk svc
 Web (TS): dashboard, import UI, Roles/Roster editor (signs ENS txs), /ledger, receipts
 MCP (TS): wraps Gateway; signs + pays with the Member's Budget Wallet
```

### Gateway public API
- `GET /v1/owners/:ens/catalog`: free. Slices visible to the caller (signature optional; none = Outside Agent view).
- `POST /v1/query`: `{ owner: ensName, question, maxSteps? }`, signed. Access Check → `403` + HCS link if rejected. Else `402` Capped Quote (`maxSteps × 0.05 ℏ`). Paid → `200 { answer, citations[], steps[], charged, refund: {amount, tx}, payout?: {amount, tx}, receipt: {topicId, sequence, hashscanUrl}, partial }`.
- `POST /v1/chunks`: direct Chunk API. `{ owner, query, k }`, 0.01 ℏ per fetch, same Access Check + Receipt.
- `POST /v1/inference`: direct Inference API over the caller's readable context. 0.05 ℏ per step, capped.
- `GET /v1/receipts/:id`, `GET /v1/ledger`.
- Owner routes, signed by the Owner's EVM wallet (holds the ENS name): `POST /v1/owners/:ens/slices` (paste/markdown/PDF), `POST /v1/owners/:ens/import/notion`, `POST /v1/owners/:ens/import/drive`, `PATCH /v1/slices/:id` (tags, visibility, source date).

**Signed request:** headers `x-c402-account` (Hedera id), `x-c402-ts`, `x-c402-sig` over `method|path|sha256(body)|ts`; key fetched from mirror node (cached); ±60s skew.

### Orchestration loop (Gateway)
Inference step → if the model asks for `fetch_chunks(query, k)` → Chunk step (only from Slices the caller may read) → repeat until the model answers or Steps reach the cap. Every Step is logged with type, cost, and Slice ids.

### Go internal services
- Chunk svc: `POST /internal/index { sliceId, text }` (split by heading, embed, store); `POST /internal/search { sliceIds[], query, k }` → chunks + scores.
- Inference svc: `POST /internal/step { messages[], tools[] }` → `{ message | toolCall }`. Streaming later if time.
- Auth: `x-internal-secret`. Not exposed publicly.

### ENS records (Sepolia, ENSIP-26 + our own keys)
- `context402.eth`: `agent-context` (what Context402 is), `agent-endpoint[web]`, `agent-endpoint[mcp]`.
- `<owner>.context402.eth` (owned by the Owner wallet): `agent-context` (Published Slice catalog summary), `agent-endpoint[web]`, `agent-endpoint[mcp]`, `context402-roles` (JSON `{ "<role>": { "tags": [...], "quota": n } }`), `context402-members` (comma list of member labels), `context402-payout` (Hedera account).
- `<member>.<owner>.context402.eth`: `hedera-account`, `context402-role`.
- Onboarding: we create `<owner>.context402.eth` and transfer it to the Owner wallet; the Owner signs Roster edits in our web app; we may send Sepolia ETH for gas.

### Data (Postgres)
`owners(ens, payout_account)` · `slices(id, owner, title, tags[], visibility, source, source_updated_at, demo)` · `chunks(id, slice_id, text, embedding vector)` · `quotes(id, account, owner, cap, expires_at, status)` · `receipts(id, quote_id, steps jsonb, charged, refund_tx, payout_tx, settlement_tx, hcs_seq, partial)` · `rejections(id, account, owner, slice_ids, reason, hcs_seq)`. Ledger rows come from the mirror node, joined to receipts.

### Env vars
Gateway: `HEDERA_NETWORK=testnet`, `GATEWAY_ACCOUNT_ID`, `GATEWAY_PRIVATE_KEY`, `HCS_TOPIC_ID`, `BLOCKY402_URL=https://api.testnet.blocky402.com`, `MIRROR_NODE_URL=https://testnet.mirrornode.hedera.com/api/v1`, `SEPOLIA_RPC_URL`, `ENS_ROOT=context402.eth`, `DATABASE_URL`, `CHUNK_SVC_URL`, `INFERENCE_SVC_URL`, `INTERNAL_SECRET`, `BUILDER_ACCOUNTS`, `PUBLIC_BASE_URL`, `NOTION_*` (per Owner, stored encrypted). Go: `DATABASE_URL`, `INTERNAL_SECRET`, `EMBEDDINGS_PROVIDER/MODEL/API_KEY`, `LLM_PROVIDER/MODEL/API_KEY` (providers TBD, Q33). Chain scripts: `SEPOLIA_PRIVATE_KEY`.

### Packages (verify at M0)
TS: `@x402/core`, `@x402/hedera`, `@x402/fetch`, `@x402/express` (2.33.0), `express`, Hedera SDK (`@hiero-ledger/sdk` per x402 docs, or `@hashgraph/sdk`), `viem` ≥2.35, `@ensdomains/ensjs` ≥5.2.5, `@modelcontextprotocol/sdk`, `@notionhq/client`, a PDF text extractor, `pg`. Go: stdlib `net/http`, `pgx`, `pgvector-go`, provider SDKs per Q33.

---

## 5. Repo and work split

```
/gateway            TS: API, x402, Access Check, orchestration, ingestion, Receipts, ledger
/services/chunk     Go
/services/inference Go
/web                TS: dashboard, import UI, Roles/Roster editor, ledger, receipts
/mcp                TS
/chain              TS: ENS registration + record scripts
/seed               demo Owner Slices + Roster
/docs               ai-use.md, prompts/, architecture.md, adr/
README.md  GLOSSARY.md  context402-plan.md
```

| Area | Owner |
|---|---|
| Gateway: x402, Capped Quote, Access Check, orchestration, Refunds, payouts, HCS, ledger API | A |
| Go Chunk + Inference services | A |
| ENS registration, records, onboarding scripts, resolver lib | B |
| Web: dashboard, Roles/Roster editor, import UI, ledger, receipts | B |
| Ingestion: paste/PDF → Notion → Drive | B |
| MCP server | B |
| Seed demo Owner | B |
| Deploy (Railway; Fly fallback) + Neon | B |
| Recruiting Owners + payers | **B leads**, A helps |
| README (A writes economics), video | B |
| `docs/ai-use.md`, prompts, submission form | A |

---

## 6. Milestones (Sun Dec 6, IST)

| Time | Milestone | Acceptance check |
|---|---|---|
| 07:15–08:00 | **M0 setup.** Repo skeleton + first commit; Gateway Hedera testnet account + HCS topic; Neon DB with pgvector; register `context402.eth` (MockUSDC); Discord outreach + Hedera fees question; verify x402 dynamic-price support | Gateway account + topic on HashScan; `context402.eth` resolves |
| 08:00–11:30 | **M1 testnet end-to-end (first goal).** A: Go Chunk svc (index + search) + Gateway paid `/v1/query` with a fixed cap, single Chunk Step, HCS Receipt. B: demo Owner name + roles/members/payout records, resolver lib, seed Slices via paste | One script: resolve `demo.context402.eth` → endpoint → signed query → Access Check from ENS → 402 → pay on testnet → chunks + Receipt. Intern → 403 + HCS rejection, no payment |
| 11:30–14:30 | **M2 full product path.** A: Go Inference svc, orchestration loop, Step metering, Refund, Owner payout, Query Quota. B: web dashboard + Roles/Roster editor, PDF + Notion import, MCP | MCP Member query runs several Steps, gets a Refund tx; Published Slice query triggers payout tx; both on HashScan |
| 14:30–16:30 | **M3 live + qualifying.** Deploy all services; ledger page; onboard pilot Owner / Outside Agents | ≥1 non-builder payment on testnet marked qualifying; live URL reachable via ENS only |
| 16:30–18:00 | **M4 docs.** README (setup, architecture, economics, HashScan links), `docs/ai-use.md`; Drive import if time | All checklist rows green |
| **17:00** | **Stretch gate** | Core qualifies? → stretch, else harden |
| 18:00–19:30 | **M5** stretch or hardening + more payers | Swap tx + HCS decision log, or no stretch claim |
| 19:30–21:00 | **M6 video** | 2–4 min, ≥720p, human voice, no speed-up |
| 21:00–22:00 | **M7 submit** | Form filled, Hedera + ENS selected, Finalist opted in |

---

## 7. Demo video outline (~3:30)

1. 0:00–0:20: Problem: agents need trustworthy context. Context402 is the context layer for x402: upload once, agents pay per query.
2. 0:20–0:45: Owner imports Notion + PDF, defines its own Roles, publishes Roster to ENS.
3. 0:45–1:30: Member agent via MCP: Capped Quote → pay → Steps → cited answer → Refund + HCS Receipt on HashScan.
4. 1:30–1:55: Intern asks for board material → rejected before any price, pays nothing; HCS rejection.
5. 1:55–2:40: Outside Agent types `pilot.context402.eth` → live ENS resolve → buys Published Slice query → Owner payout tx.
6. 2:40–3:15: Ledger: qualifying revenue, Refunds, Owner payouts (data cost), network fees, all HashScan-linked.
7. 3:15–3:30: Same model for a person's own agents; wrap. (Stretch beat only if shipped.)

---

## 8. Risks and fallbacks

| Risk | Fallback |
|---|---|
| No pilot Owner | Seeded demo Owner; Outside Agents carry qualifying revenue; label honestly |
| No non-builder payers | Reciprocal deals with other teams; escalate at 12:00 |
| x402 middleware can't price per request | Build the 402 response by hand with `@x402/core` server + facilitator client; A decides at M0 |
| Go + TS integration friction | Freeze internal JSON contracts at M0; Go services ship index/search first |
| ENS subname/transfer flow slow (ENSv2 beta) | Fall back to records on `context402.eth` subnames we own, with the Owner's address recorded; mark as limitation |
| Ingestion breadth | Order: paste → PDF → Notion → Drive. Drive cut first |
| Providers not chosen (Q33) | M1 Chunk svc needs only embeddings; decide both before 11:30 (M2) |
| Deploy issues | Deploy by 14:30 latest; Fly fallback |
| Time | Cut: stretch → Drive → Notion → streaming → MCP polish. Never cut payers, ledger, ENS, intern reject, payouts |

---

## 9. Unverified items

| Item | Who / when |
|---|---|
| Per-request dynamic price in `@x402/express` / Blocky402 HBAR minimums | A, M0 |
| ENSv2 Sepolia: register, create + transfer subnames, set text records (ensjs ≥5.2.5) | B, M0 |
| Hedera key signature verification via mirror node | A, M1 |
| Whether network fees count as "compute" | Hedera Discord, any time |
| Embedding + LLM providers | Sachindra, before M2 |
| SaucerSwap testnet for stretch | A, only after 17:00 gate |
| Pilot Owner identity | B, by 12:00 |

---

Reply **"approved"** to start building this plan, or tell me what to change.
