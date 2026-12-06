# AI use

This file records how AI assistance was used to build Context402, what the product itself uses AI for, and where the prompts and specifications live in this repository.

## Tools and models

| Where | Tool / model | What it did |
|---|---|---|
| Planning, review, and tickets #2–#12 | Claude Code with Claude Opus 5.5 | Ran the planning, implemented every earlier ticket (#2–#12: the Gateway, Go services, chain scripts, imports, Access Check, Orchestrated query, payouts, Query Quota and ledger), and reviewed every ticket. Commit trailers in the history name `Claude Opus 5.5`. |
| Tickets #13, #17 and #18 | OpenCode Go with DeepSeek V4.1 Flash | Implemented the Owner dashboard (#13), the MCP server (#17) and these docs (#18). Claude reviewed all three. |
| Product inference | OpenCode Go, `deepseek-v4.1-flash` primary and `glm-5.3-flash` fallback (ADR-0007) | Serves one model Step per call for `/v1/query` and `/v1/inference`. |
| Product embeddings | OpenCode Go, `text-embedding-3-small` (ADR-0006) | Embeds Chunks at import and query text at search time. |

The two builders set the product direction, made the locked decisions, approved the plan, ran the live testnet checks, and accepted or rejected the AI's work. The human contribution is the interview, the decisions, the review judgement and the live verification, not just the prompts.

## How the work was organised

1. **Interview, then plan.** The team used [`context402-agent-interview-brief.md`](../context402-agent-interview-brief.md) as the interview prompt and constraint list. The result was [`context402-plan.md`](../context402-plan.md), which was reviewed and approved before implementation.
2. **Tickets as GitHub issues.** Work was split into GitHub issues in `hiitssumi/Context402`, each with acceptance criteria. The issue tracker conventions are in [`docs/agents/issue-tracker.md`](agents/issue-tracker.md). Branches are named `ticket/<n>-...`; the build log is [`tasks/todo.md`](../tasks/todo.md).
3. **Decisions as ADRs.** Lasting technical choices were written down in [`docs/adr/`](adr/) before or with the code: access rules in the Gateway, metered Steps and Refunds, Go services, request signing, Slice storage, OpenCode Go embeddings and inference, Notion token encryption, the ENSv2 layout, the x402 Capped Quote, payouts, Query Quota, the ledger, the MCP server and the Owner dashboard.
4. **Tests first where it mattered.** The Gateway was tested at its HTTP seam with in-memory fakes; the Go services were tested at their internal HTTP seam against real Postgres + pgvector. CI runs type checks, the TypeScript suites (Gateway, chain scripts, dashboard, MCP server), `gofmt`, `go vet` and `go test -race`.
5. **Live verification.** Testnet runs decided acceptance: real ENS resolution, real Blocky402 settlement, real Refunds and payouts, HCS Receipts read back from the mirror node, and the 12-Receipt ledger run. These are recorded with real ids in the review sections of [`tasks/todo.md`](../tasks/todo.md).
6. **Review passes.** Changes went through separate AI review passes (`verify-backend`, `code-review`, `simplify`) plus a human read. Review findings and fixes are in `tasks/todo.md`.
7. **Corrections became rules.** Mistakes and their fixes were recorded in [`tasks/lessons.md`](../tasks/lessons.md) so later tickets did not repeat them. Examples: provider terms before wiring an API into the product, HashScan's transaction link format, and the replay guard for the x402 paid retry.

The history has small, reviewable commits grouped by ticket, each tied to its pull request number in the subject, not one generated drop.

## Where prompts and specifications live

| File | What it is |
|---|---|
| [`context402-agent-interview-brief.md`](../context402-agent-interview-brief.md) | The interview prompt and hard constraints handed to the coding agent before planning. |
| [`context402-plan.md`](../context402-plan.md) | The approved build plan and product/API spec, including the economic model and milestones. |
| [`GLOSSARY.md`](../GLOSSARY.md) | The domain vocabulary the code, docs and UI must use. |
| [`docs/adr/`](adr/) | The architecture decision records; each one is a prompt-sized decision with its consequences. |
| [`tasks/todo.md`](../tasks/todo.md) | Every ticket's checklist and review section, including what was verified live. |
| [`tasks/lessons.md`](../tasks/lessons.md) | Corrections that became rules for later work. |
| [`CLAUDE.md`](../CLAUDE.md) | Repository instructions for coding agents (issue tracker, triage labels, domain docs). |
| [`docs/agents/domain.md`](agents/domain.md), [`docs/agents/issue-tracker.md`](agents/issue-tracker.md), [`docs/agents/triage-labels.md`](agents/triage-labels.md) | Agent instructions for reading the domain docs, filing issues and applying triage labels. |
| [`gateway/src/orchestrator.ts`](../gateway/src/orchestrator.ts) | The product's inference system prompt and its `fetch_chunks` tool definition. |
| [`gateway/src/caller-routes.ts`](../gateway/src/caller-routes.ts) | The request validation, Access Check, orchestration, Refund, payout and Receipt flow. |
| [`services/inference/`](../services/inference/) | The OpenAI-compatible model client, the per-Query `x-opencode-session`, and the fallback. |
| [`services/chunk/`](../services/chunk/) | Splitting, embedding, indexing and restricted search. |
| [`mcp/README.md`](../mcp/README.md), [`docs/adr/0016-mcp-server-local-stdio.md`](adr/0016-mcp-server-local-stdio.md) | The MCP server: tool surface, configuration variables, quote ceiling and ENS discovery decision. |

Coding-agent chat transcripts are not stored in the repository. The durable specifications are the files above, and the GitHub issues hold each ticket's acceptance criteria. No prompt is reproduced here that is not also in one of those files.

## What the product sends to AI providers

- **Inference:** for `/v1/query` and `/v1/inference`, the Gateway sends the system prompt, the caller's conversation, the tool definition, and the Chunks returned by the Chunk service to OpenCode Go. The model returns a message or a `fetch_chunks` tool invocation.
- **Embeddings:** the Chunk service sends Chunk text at import and the query text at search time to OpenCode Go.
- **MCP server:** the local MCP server in `mcp/` (ADR-0016) sends the same signed Gateway requests as any other caller, so its queries and answers travel the same inference path above. The Budget Wallet key stays in the MCP client's environment and is never sent to the Gateway.
- **No on-chain AI:** no model runs on Hedera. Hedera carries payments, Receipts, rejections, Refunds and payouts; ENS carries the names, Roles and Roster.

## Honest limits

- The AI wrote substantial code, but the team chose the product, approved the plan, reviewed the diffs, and rejected work that did not pass the live checks. `tasks/todo.md` records the review fixes rather than hiding them.
- Some paths are tested against stubs, not live third parties (for example Notion and a public Drive file); `tasks/todo.md` says which.
- The demo payers are builder-funded, so every live payment is non-qualifying. The Receipts and ledger say so.
- This repository is the testnet build. The AI did not verify mainnet behaviour because mainnet is out of scope.
