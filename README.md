# Context402

Context402 is the context layer for x402. An Owner uploads its context as Slices, and Members and Outside Agents pay per query in HBAR. Context402 sells the engineering of retrieving, composing and governing that context, and writes a public Receipt to Hedera Consensus Service (HCS) for every paid query. If HCS is unreachable after settlement, the result is still returned with `receipt: null` and the failure is logged.

**Testnet only.** Payments, Refunds, Owner payouts and Receipts are on Hedera testnet. ENS is on Sepolia. There is no mainnet support, and the HBAR here is test HBAR.

- Plan: [`context402-plan.md`](context402-plan.md)
- Vocabulary: [`GLOSSARY.md`](GLOSSARY.md)
- Decisions: [`docs/adr/`](docs/adr/)
- AI use: [`docs/ai-use.md`](docs/ai-use.md)

## How it works

1. **ENS discovery.** A caller starts with an Owner name such as `demo.context402.eth` and resolves `agent-endpoint[web]`, the Published Slice catalog summary, and the Owner's Roles and Roster from ENS on Sepolia.
2. **Signed request.** The caller signs `METHOD|path|sha256hex(body)|ts` with its Hedera key (`x-c402-account`, `x-c402-ts`, `x-c402-sig`). Owner routes use the same canonical string with the Owner wallet's EVM key and EIP-191.
3. **Access Check.** The Gateway reads the Owner's Roster (60s cache), turns the caller's account into a Role, and decides which Slices it may read. A rejected request gets `403` with an HCS rejection record when HCS is reachable, and is never quoted or charged. Query Quota is checked here too.
4. **402 Capped Quote.** A request that passes the Access Check gets `402` with x402 `exact` requirements, a quote id, and a 120s expiry. The quote is bound to the signing account and to the exact request body.
5. **Payment.** The caller pays the Capped Quote in HBAR over x402 through Blocky402. The payer must be the same account that signed the request.
6. **Metered Steps.** The Gateway runs the work and meters every Step: an inference call is `0.05 ℏ`, a Chunk fetch is `0.01 ℏ`. Chunk searches only cover Slices the caller may read.
7. **Settle.** The Gateway settles the x402 payment, then writes the result.
8. **Refund.** If the Steps cost less than the cap, the unused value is returned on-chain. A cap hit returns a partial result, charges the full cap, and pays no Refund.
9. **Owner payout.** When an Outside Agent's paid query read a Published Slice, the Owner receives 50% of the charged amount.
10. **HCS Receipt.** The Gateway writes the query, Steps, price, charged amount, Refund, payout, source/freshness claims and settlement transaction to HCS. The Receipt is public: treat the query text, account id and amounts as public.
11. **Ledger.** `GET /v1/ledger` and `GET /ledger` read the HCS Receipts back and join them to the Gateway account's transactions on the mirror node. Nothing is counted without a matching successful transaction.

```mermaid
flowchart LR
  Caller["Caller agent<br/>(Member or Outside Agent)"] -->|"signed request + x402 HBAR"| GW["Gateway (TypeScript)<br/>Access Check, Capped Quote,<br/>metering, settle, Refund, payout, Receipt"]
  GW -->|"ENS records (cached)"| ENS["ENS on Sepolia<br/>root, Owner, Roster, endpoints"]
  GW -->|"x402 verify / settle"| B4["Blocky402 facilitator<br/>Hedera testnet"]
  GW -->|"HCS Receipt + rejection"| HCS["Hedera HCS topic"]
  GW -->|"mirror reads"| MIR["Hedera mirror node"]
  GW -->|"HBAR Refund / payout"| HED["Hedera accounts"]
  GW -->|"internal HTTP + shared secret"| CHUNK["Go Chunk service"]
  GW -->|"internal HTTP + shared secret"| INF["Go Inference service"]
  CHUNK -->|"Slices, Chunks, embeddings"| DB["Neon Postgres + pgvector"]
  INF -->|"OpenCode Go chat completions"| LLM["OpenCode Go"]
  CHUNK -->|"OpenCode Go embeddings"| LLM
```

ENS records used by the Gateway:

| Name | Records |
|---|---|
| `context402.eth` | `agent-context`, `agent-endpoint[web]`, `agent-endpoint[mcp]` |
| `<owner>.context402.eth` | the same three, plus `context402-roles`, `context402-members`, `context402-payout` |
| `<member>.<owner>.context402.eth` | `hedera-account`, `context402-role` |

## Economic model

Amounts are in HBAR (ℏ); 1 ℏ = 100,000,000 tinybars. Prices are product prices, not a pass-through of provider bills.

### Step prices

| Step | Price | Tinybars |
|---|---:|---:|
| Chunk fetch | `0.01 ℏ` | 1,000,000 |
| Inference step | `0.05 ℏ` | 5,000,000 |

### Capped Quote

- `/v1/query` and `/v1/inference` quote `maxSteps × 0.05 ℏ`. `maxSteps` defaults to 10 (`0.5 ℏ`) and must be 1–20 (`1 ℏ` at the maximum).
- `/v1/chunks` is exactly one Chunk fetch: `0.01 ℏ`. Its price is its cap, so charged = cap and there is no Refund.
- A quote lives 120s in Gateway memory, is single-use, and is bound to the signing account and request body.

### Refund

- Refund = cap − charged, sent on-chain by the Gateway account with the memo `Context402 Refund <quoteId>`.
- A Refund below `0.001 ℏ` is skipped and reported as skipped, because the transfer fee would exceed it.
- Hitting the cap returns `partial: true` with the Chunks fetched so far, charges the full cap, and pays no Refund.

Worked example from the live run: `maxSteps` 4 → cap `0.2 ℏ`; Steps were inference (`0.05`) → Chunk fetch (`0.01`) → inference (`0.05`), charged `0.11 ℏ`, Refund `0.09 ℏ`.

### Owner payout

- An Owner receives 50% of the charged amount (tinybars, rounded down) when **both** are true: the payer is an Outside Agent, and the query read at least one Published Slice.
- Member queries pay no Owner payout, even if they read a Published Slice: Members pay from the Owner's own Budget Wallets, so paying the Owner from those payments would be circular.
- The payout goes to the Owner's `context402-payout` ENS record, immediately after settlement and any Refund, with the memo `Context402 payout <quoteId>`. It is recorded in the Receipt. If the record is missing or `0.0.0`, the payout is reported as skipped. If the transfer fails, it is reported as failed and logged.
- Owner payouts are the Gateway's data cost.

### Qualifying Revenue vs builder-funded payments

- **Qualifying Revenue** is query payment from accounts neither controlled nor funded by the builders.
- Builder accounts come from `BUILDER_ACCOUNTS`. A payer is non-qualifying if it is a builder account, or if the mirror node shows it ever received HBAR from a builder (newest first, up to 1,000 transactions; beyond that it counts as non-qualifying because it cannot be shown clean).
- The Gateway account is never treated as a funder; otherwise its Refunds and payouts would taint every payer.
- Every Receipt carries `qualifying: true|false`, and the ledger checks the flag again against the mirror node.
- In the current demo, **all live payments are non-qualifying** because the demo payers were funded by the builders. That is stated rather than hidden.

### Query Quota

- A Role may set `quota`: paid queries per Member account per Owner per UTC day.
- A Role without `quota` is unlimited. Outside Agents have no Role and therefore no quota.
- The Access Check refuses a Member at its quota with `403` and an HCS rejection; no quote is made. A query counts only once its payment settles.

### Who pays network fees

| Fee | Who pays it |
|---|---|
| x402 settlement fee | Blocky402's fee payer (the live runs recorded `0.0.7162784`), not the buyer or the Gateway |
| HCS Receipt and rejection writes | Gateway account |
| Refund transfer | Gateway account (about `0.002 ℏ` observed on testnet) |
| Owner payout transfer | Gateway account |

The public ledger counts network fees as every successful transaction the Gateway account paid for (Receipts, rejections, Refunds, payouts). Settlement fees are Blocky402's and are not included in that total.

## Costs we pay off-chain

These costs are paid by the builders outside the chain. They are **not** included in the Step prices, and the on-chain ledger does not show them.

| Cost | How it is paid | Reflected in Step prices? |
|---|---|---|
| LLM inference for `/v1/query` and `/v1/inference` | OpenCode Go subscription; primary `deepseek-v4.1-flash`, fallback `glm-5.3-flash` (ADR-0007) | No. Inference is a flat subscription cost; a Step is priced at `0.05 ℏ` regardless of token count. |
| Embeddings for Chunks and queries | OpenCode Go `text-embedding-3-small`, list price `$0.02 / 1M input tokens` against the Go allowance (ADR-0006) | No. A Chunk fetch Step is priced at `0.01 ℏ`, not at embedding cost. |
| Neon Postgres + pgvector | Paid by the builders | No. |
| Hosting the Gateway and Go services | Paid by the builders | No. |
| Notion and Google Drive API calls | Not charged to buyers; Notion uses the Owner's integration token, and Drive reads anyone-with-link files | No. |
| Builder time | Not priced | No. |

What **is** metered: each inference call (`0.05 ℏ`) and each Chunk fetch (`0.01 ℏ`), both listed as Steps on the Receipt. What is **not** metered separately: import-time splitting and embedding, the embedding call inside a Chunk fetch, LLM token counts, provider subscription fees, hosting, and on-chain fees (those are paid by the Gateway or Blocky402 as described above and counted in the ledger, but not charged as a Step). The demo runs on testnet, so no real money changes hands.

## API reference

Caller routes use the Hedera signature headers `x-c402-account`, `x-c402-ts`, `x-c402-sig` over `METHOD|path|sha256hex(body)|ts` (±60s). Owner routes use `x-c402-address`, `x-c402-ts`, `x-c402-sig` (EIP-191, same canonical string); the signer must be the current owner of the ENS name. Paid caller routes return `402` with a `PAYMENT-REQUIRED` header first; the paid retry carries `PAYMENT-SIGNATURE` and must repeat the signed request byte for byte. Only the Owner routes (`/v1/owners/...`, `/v1/slices/...`) send CORS headers, so the browser dashboard can call them; paid routes and `/ledger` stay origin-free.

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| `GET` | `/health` | none | — | `200 {status:"ok"}` or `503 {status:"degraded",down:[...]}` |
| `GET` | `/v1/owners/:ens/catalog` | optional caller signature; none = Outside Agent view | — | `{owner, account, role, slices:[{id,title,tags,visibility,sourceUpdatedAt,demo}]}` |
| `POST` | `/v1/chunks` | caller signature + payment | `{owner, query, k? (1–50, default 5), sliceIds? (≤50)}` | `{chunks:[{chunkId,sliceId,text,score,citation}], charged, settlement:{txId,hashscanUrl}, payout, receipt}` |
| `POST` | `/v1/query` | caller signature + payment | `{owner, question (≤1000 chars), maxSteps? (1–20, default 10)}` | `{answer, partial, citations, chunks, steps, charged, refund, settlement, payout, receipt}` |
| `POST` | `/v1/inference` | caller signature + payment | `{owner, messages (1–20 user/assistant turns, ≤4,000 chars, last turn user), maxSteps?}` | same shape as `/v1/query` |
| `GET` | `/v1/ledger` | none | — | `{gatewayAccount, topicId, totals:{qualifyingRevenue,nonQualifyingRevenue,refunds,payouts,networkFees}, rows}`; `503` if not configured |
| `GET` | `/ledger` | none | — | HTML rendered by the Gateway of the same ledger |
| `GET` | `/v1/owners/:ens/slices` | Owner wallet signature | — | `{slices:[{id,title,tags,visibility,source,sourceUrl,sourceUpdatedAt,demo}]}` (Private and Published) |
| `POST` | `/v1/owners/:ens/slices` | Owner signature | `{title, text XOR pdf (base64), tags?, visibility?, sourceUpdatedAt?, demo?}` | `201 {slice, chunks}` |
| `PATCH` | `/v1/slices/:id` | Owner signature | `{tags?, visibility?, sourceUpdatedAt?}` | updated Slice |
| `PUT` | `/v1/owners/:ens/notion` | Owner signature | `{token}` | `204`; the token is checked with Notion and stored sealed, never returned |
| `GET` | `/v1/owners/:ens/notion/pages` | Owner signature | — | `{pages:[{id,title,url,lastEditedTime}]}` |
| `POST` | `/v1/owners/:ens/import/notion` | Owner signature | `{pageIds (1–20), tags?, visibility?, sourceUpdatedAt?}` | `201 {slices}` |
| `POST` | `/v1/owners/:ens/import/drive` | Owner signature | `{link, title?, tags?, visibility?, sourceUpdatedAt?}` | `201 Slice` |

Error meanings: `400` invalid input, `401` missing/stale/bad signature, `403` Access Check rejection (with an HCS record when HCS is reachable), `404` unknown Slice, `413` body over 5 MB, `502` an upstream service or provider failed, `503` health degraded or ledger not configured. A failed `/v1/query` or `/v1/inference` loop settles nothing.

The Receipt is written to HCS with `type: "receipt"` and includes `quoteId`, `owner`, `account`, `query`, `steps`, `price`, `charged`, `refund`, `partial`, `payout`, `qualifying`, `freshness` and `settlementTx`. Rejections use `type: "rejection"` with the Owner, account, Role, Slice ids and reason.

## Owner dashboard (`web/`)

A Vite + React + TypeScript single-page app. It calls the Gateway's public HTTP API directly and signs every Owner request with the connected wallet, so there is no Context402 session, cookie or backend-for-frontend (ADR-0017).

What it does today (part 1):

- Connect an injected Sepolia wallet (MetaMask) and enter the ENS name that wallet holds.
- List all of the Owner's Slices, Private and Published (`GET /v1/owners/:ens/slices`).
- Paste upload a Slice: title, tags, visibility, optional source date, text (`POST /v1/owners/:ens/slices`).
- Edit tags, visibility and source date inline (`PATCH /v1/slices/:id`).

Roles/Members editing, ENS writes and onboarding are not built yet.

Run it with the Gateway up:

```sh
cd web
cp .env.example .env     # VITE_GATEWAY_URL, default http://localhost:8080
npm install
npm run dev
```

`npm run typecheck`, `npm test` and `npm run build` are the CI checks. The Gateway must allow the SPA's origin on the Owner routes via `CORS_ORIGIN` (default `*`).

## MCP server (`mcp/`)

A local [MCP](https://modelcontextprotocol.io) server over stdio, in its own `mcp/` package. It lets any MCP-capable agent use Context402 with a Member's Budget Wallet: list Slices, ask a question over an Owner's context, and read the public Receipt (ADR-0016).

- The Budget Wallet signs every Gateway request with its Hedera key (ADR-0010) and pays the 402 Capped Quote from that wallet. The key stays in the MCP client's environment on the Member's machine and is never sent to the Gateway.
- The Gateway origin is discovered from the Owner's `agent-endpoint[mcp]` ENS text record on Sepolia, not hard-coded. An ENS-derived endpoint must be `https`; `GATEWAY_URL` is a local-development override only, and plain `http` is allowed there only for `localhost`/`127.0.0.1`.
- At startup the server checks that `HEDERA_PRIVATE_KEY` is the `HEDERA_ACCOUNT_ID` account's key on the mirror node, and fails clearly if not.

| Tool | What it does |
|---|---|
| `list_slices` | Signed `GET /v1/owners/:ens/catalog`: the Slices the Budget Wallet's Role may read, and its Role. Call it first. |
| `query_context` | Signs `POST /v1/query`, pays the 402 Capped Quote from the Budget Wallet and retries the identical signed body. Returns the answer, citations, Steps, charge, Refund, payout, settlement and Receipt link. |
| `get_receipt` | Reads a Receipt from the Hedera mirror node (reassembling chunked messages) and returns it with a HashScan link. |

`MAX_QUOTE_HBAR` (default `1 ℏ`) is a hard ceiling: a Capped Quote above it is refused and not paid. The same limit is the x402 client's per-payment cap, and the wallet balance is the Member's overall limit. A rejected Access Check (`403`) is returned with its reason and HashScan link and never results in a payment.

Configuration is by environment variable, set in the MCP client's config, never committed:

| Variable | Required | Meaning |
|---|---|---|
| `CONTEXT402_OWNER` | yes | Owner ENS name, e.g. `demo.context402.eth`. |
| `HEDERA_ACCOUNT_ID` | yes | The Budget Wallet's Hedera account (`0.0.x`). |
| `HEDERA_PRIVATE_KEY` | yes | The Budget Wallet's DER-encoded private key. |
| `SEPOLIA_RPC_URL` | no | Sepolia RPC for the ENS lookup (a public default is used if unset). |
| `MIRROR_NODE_URL` | no | Mirror node API, default `https://testnet.mirrornode.hedera.com/api/v1`. |
| `HASHSCAN_NETWORK` | no | HashScan network for transaction links, default `testnet`. |
| `MAX_QUOTE_HBAR` | no | Hard ceiling per Capped Quote in HBAR, default `1`. |
| `GATEWAY_URL` | no | Local-development Gateway override; unset in normal use. |

To add it to an MCP client (Claude Desktop, Claude Code, or a project `.mcp.json`), see [`mcp/README.md`](mcp/README.md) for the exact config with placeholders.

## Setup

### Prerequisites

- Node.js 22 and npm (CI uses Node 22)
- Go 1.26.4 (the version in [`services/go.mod`](services/go.mod))
- Postgres 17 with pgvector, or Docker
- A Hedera testnet account with HBAR, and an HCS topic
- A Sepolia RPC URL and a wallet with Sepolia ETH for the ENS scripts
- An OpenCode Go API key for embeddings and inference
- Blocky402 testnet access (no API key in the current setup)

### Environment files

Copy each example and fill it in. The Gateway and Go services read process environment variables, not dotenv files; load the file into the shell before starting them (the smoke script is the exception: it loads `chain/.env.demo` itself).

| Package | Example | Notes |
|---|---|---|
| Gateway | [`gateway/.env.example`](gateway/.env.example) | `GATEWAY_ACCOUNT_ID`, `GATEWAY_PRIVATE_KEY`, `HCS_TOPIC_ID`, `SECRETS_KEY`, `INTERNAL_SECRET`, `SEPOLIA_RPC_URL`, `CHUNK_SVC_URL`, `INFERENCE_SVC_URL`, `FACILITATOR_URL`, `BUILDER_ACCOUNTS`, `CORS_ORIGIN` |
| Owner dashboard | [`web/.env.example`](web/.env.example) | `VITE_GATEWAY_URL` (default `http://localhost:8080`) |
| MCP server | [`mcp/README.md`](mcp/README.md) | No dotenv file: set `CONTEXT402_OWNER`, `HEDERA_ACCOUNT_ID`, `HEDERA_PRIVATE_KEY` and the optional vars in the MCP client's config |
| Go services | [`services/.env.example`](services/.env.example) | `DATABASE_URL`, `INTERNAL_SECRET`, `EMBEDDINGS_PROVIDER`, `EMBEDDINGS_API_KEY`, `INFERENCE_API_KEY`; models and base URLs are optional |
| Chain scripts | [`chain/.env.example`](chain/.env.example) | `ENS_ROOT`, `SEPOLIA_RPC_URL`, `SEPOLIA_PRIVATE_KEY` or `SEPOLIA_KEY_FILE`, `PUBLIC_BASE_URL`, `DEMO_*_ACCOUNT`, `HEDERA_OPERATOR_*` |

`chain/.env.demo` is generated by `npm run hedera:demo` and is gitignored. It holds the demo accounts and their private keys; never commit it.

### Postgres + pgvector

```sh
docker run --rm --name context402-pg \
  -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=c402 \
  -p 5432:5432 pgvector/pgvector:pg17
```

Use `DATABASE_URL=postgres://postgres:postgres@localhost:5432/c402?sslmode=disable` for the Go services. The Chunk service applies the migrations in [`services/migrations`](services/migrations) on start.

### Run the Go services

In separate shells, with `services/.env.example` loaded:

```sh
cd services
go run ./cmd/chunk        # :8081, migrates Postgres
go run ./cmd/inference    # :8082
```

Both internal APIs require `x-internal-secret: $INTERNAL_SECRET`; they are not public.

### Run the Gateway

With `gateway/.env.example` loaded and the two Go services running:

```sh
cd gateway
npm ci
npm run dev               # :8080
```

Check `curl http://localhost:8080/health`.

### Run the MCP server

With the Gateway up and the Owner's `agent-endpoint[mcp]` record published, add the server to your MCP client using [`mcp/README.md`](mcp/README.md). To run it by hand:

```sh
CONTEXT402_OWNER=demo.context402.eth \
HEDERA_ACCOUNT_ID=0.0.1234567 \
HEDERA_PRIVATE_KEY="<DER-encoded private key of the Budget Wallet>" \
npm --prefix mcp install && npm --prefix mcp start
```

The process speaks MCP on stdin/stdout; logs go to stderr. For local development before an ENS record exists, set `GATEWAY_URL=http://localhost:8080`.

### Tests

```sh
# Gateway (fakes; no network)
cd gateway && npm ci && npm run typecheck && npm test

# Owner dashboard (signing, API mapping; no network)
cd web && npm ci && npm run typecheck && npm test && npm run build

# MCP server (fake Gateway, ENS and mirror; no network, no HBAR)
cd mcp && npm ci && npm run typecheck && npm test

# Chain scripts (fake reader; no network)
cd chain && npm ci && npm run typecheck && npm test

# Go services (needs Postgres + pgvector; creates a fresh test database)
cd services
TEST_DATABASE_URL='postgres://postgres:postgres@localhost:5432/c402?sslmode=disable' go test ./...
test -z "$(gofmt -l .)" && go vet ./...
```

CI runs the same suites, with a `pgvector/pgvector:pg17` service for the Go tests: [`.github/workflows/ci.yml`](.github/workflows/ci.yml).

### Testnet smoke and chain scripts

The smoke script is the end-to-end check with real ENS, a real Gateway, Blocky402 and HBAR. It loads `chain/.env.demo` and needs the Gateway environment plus `GATEWAY_URL`, `SEPOLIA_RPC_URL` and the demo keys:

```sh
cd gateway
npm run smoke -- demo.c402test.eth
```

It checks: employee Chunk query (402 → pay → Chunks + Receipt), orchestrated query (Steps + Refund + Receipt), direct inference, intern forbidden Slice (403 + HCS rejection, no payment), and Outside Agent Published Slice query (50% Owner payout). `demo.c402test.eth` is the test root with live demo accounts; `demo.context402.eth` still has placeholder `0.0.0` accounts until it is re-published with `.env.demo`.

The ENS and Hedera demo scripts live in [`chain/`](chain/):

```sh
cd chain
npm run hedera:demo       # create demo Hedera accounts + HCS topic, write .env.demo
npm run publish:sepolia   # register/refresh ENS names and records on Sepolia
npm run read-back         # print every published record; non-zero exit on problems
```

`publish:sepolia` is re-runnable: it skips names and records already correct, mints ENS test USDC if needed, and saves deployed resolver/registry addresses in [`chain/deployments/sepolia.json`](chain/deployments/sepolia.json). It needs Sepolia ETH for gas.

## Verify it yourself

The live demo topic is [`0.0.11762143`](https://hashscan.io/testnet/topic/0.0.11762143). The earlier demo topic was [`0.0.11761658`](https://hashscan.io/testnet/topic/0.0.11761658).

| What | HashScan |
|---|---|
| HCS Receipts + rejections topic | https://hashscan.io/testnet/topic/0.0.11762143 |
| Gateway test account (receives payments, pays Refunds, payouts, HCS) | https://hashscan.io/testnet/account/0.0.11762141 |
| Outside Agent test account | https://hashscan.io/testnet/account/0.0.11762142 |
| Owner payout account (demo) | https://hashscan.io/testnet/account/0.0.11761657 |
| Demo Member `employee` | https://hashscan.io/testnet/account/0.0.11761655 |
| Demo Member `intern` | https://hashscan.io/testnet/account/0.0.11761656 |
| Blocky402 fee payer in the recorded runs | https://hashscan.io/testnet/account/0.0.7162784 |

In the last live ledger run, `GET /v1/ledger` verified 12 Receipts from topic `0.0.11762143`, matched 4 Refunds and 6 payouts to the Gateway's real debits, and showed every payment as non-qualifying because the demo payers were builder-funded. Start the Gateway and open [`/ledger`](http://localhost:8080/ledger) to see the same books; every settlement, Refund and payout row links to its HashScan transaction through the `hashscanUrl` the Gateway generates. Transaction ids are not hard-coded in this README.

## Repo layout

```
gateway/                  TypeScript Gateway: caller and Owner routes, Access Check,
                          Capped Quote, x402 payment, orchestration, Receipts,
                          Refunds, payouts, ledger; smoke script
services/                 Go module
  cmd/chunk               Chunk service: migrations, split, embed, index, search
  cmd/inference           Inference service: one model Step per call
  chunk/ inference/       service code
  migrations/             Postgres schema (owners, slices, chunks, quotes, receipts, rejections)
  internal/               shared secret, HTTP JSON, test database helpers
chain/                    ENSv2 publish/read-back scripts, Hedera demo accounts
web/                      Owner dashboard SPA: Vite + React + TypeScript, signed by the
                          Owner wallet, calls the Gateway directly (ADR-0017)
mcp/                      MCP server over stdio: list Slices, query context and read
                          Receipts with a Member's Budget Wallet (ADR-0016)
docs/adr/                 architecture decision records
docs/agents/              agent instructions for this repo
tasks/                    build log and lessons
context402-plan.md        approved build plan
context402-agent-interview-brief.md  interview prompt and hard constraints
GLOSSARY.md               domain vocabulary
```

The `seed/` package from the plan is not in this checkout.

## ADRs

| ADR | Decision |
|---|---|
| [0001](docs/adr/0001-access-rules-enforced-by-server.md) | Access rules are enforced by the Gateway; rejections are recorded on HCS. |
| [0002](docs/adr/0002-metered-steps-capped-quote-refund.md) | Metered Steps with a Capped Quote and Refund. |
| [0003](docs/adr/0003-go-for-chunk-and-inference-services.md) | Go for the Chunk and Inference services; TypeScript for the Gateway. |
| [0004](docs/adr/0004-owner-requests-signed-with-eip191.md) | Owner requests are signed with EIP-191 over the canonical request. |
| [0005](docs/adr/0005-chunk-service-owns-slice-storage.md) | The Chunk service owns Slice and Chunk storage. |
| [0006](docs/adr/0006-embeddings-via-opencode-go.md) | Embeddings via OpenCode Go, `text-embedding-3-small`, 1536 dimensions. |
| [0007](docs/adr/0007-inference-via-opencode-go.md) | Inference via OpenCode Go: DeepSeek primary, GLM fallback. |
| [0008](docs/adr/0008-notion-tokens-encrypted-by-gateway.md) | Notion tokens are encrypted by the Gateway; the Chunk service stores ciphertext. |
| [0009](docs/adr/0009-ensv2-layout-for-root-and-owners.md) | ENSv2 layout: one shared resolver, a subregistry per parent name. |
| [0010](docs/adr/0010-caller-requests-signed-with-hedera-key.md) | Caller requests are signed with the Budget Wallet's Hedera key. |
| [0011](docs/adr/0011-capped-quote-as-x402-exact-requirements.md) | Capped Quote as per-request x402 `exact` requirements in Gateway memory. |
| [0012](docs/adr/0012-orchestration-loop-and-refunds.md) | Orchestration loop, cap and Refunds. |
| [0013](docs/adr/0013-owner-payouts-and-qualifying-revenue.md) | Owner payouts and Qualifying Revenue flags. |
| [0014](docs/adr/0014-query-quota-per-member-per-day.md) | Query Quota per Member per UTC day, counted on settlement. |
| [0015](docs/adr/0015-ledger-from-hcs-receipts-and-mirror-node.md) | Ledger from HCS Receipts joined to the mirror node. |
| [0016](docs/adr/0016-mcp-server-local-stdio.md) | The MCP server runs locally over stdio, keeps the Budget Wallet key local, and discovers the Gateway from ENS. |
| [0017](docs/adr/0017-owner-dashboard-web-app.md) | The Owner dashboard is an SPA that calls the Gateway directly, signed by the Owner wallet. |

## Status and limits

- **Testnet only.** Hedera testnet and ENS on Sepolia; no mainnet.
- **Single Gateway instance.** Capped Quotes (120s, up to 10,000 open) and Query Quota counts live in Gateway memory. A restart drops open quotes and the day's counts. A second instance would split both.
- **Ledger scope.** The ledger reads the latest 100 HCS messages and up to 2,000 Gateway transactions; older history needs paging or a Receipts table. The `quotes` and `receipts` tables exist but are not yet the source of the ledger.
- **No request throttling yet.** The replay guard is in-process, and a funded caller can still send many distinct rejected requests; request throttling is left to deploy.
- **Deploy pending.** No public Gateway URL is recorded in this repository; the chain config defaults `agent-endpoint[web]` to the placeholder `https://context402.example`. The live test root is `demo.c402test.eth`; the real `demo.context402.eth` still has placeholder `0.0.0` Hedera accounts until its wallet re-runs `publish:sepolia` with `.env.demo`.
- **No Qualifying Revenue yet.** The demo payers are builder-funded, so the ledger shows every payment as non-qualifying. It says so.
- **Import coverage.** Paste, PDF, Notion and Drive are implemented; the Notion and Drive paths were not all live-tested with real third-party accounts (see `tasks/todo.md`).
- **MCP server not live-tested.** `mcp/` is covered by tests against a fake Gateway, ENS lookup and mirror node, and the real x402 payer mirrors the passing smoke script, but it has not run against Sepolia and Hedera testnet with a funded Member key. An Owner must publish its own `agent-endpoint[mcp]` record before the server will start (see `tasks/todo.md`).
- **Dashboard is part 1.** `web/` connects a wallet, lists Slices, uploads by paste and edits tags/visibility/source date. Roles/Members editing, ENS writes and onboarding are not built yet.
