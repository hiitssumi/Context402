# 0016 — MCP server runs locally, stdio, and discovers the Gateway in ENS

Status: accepted (2026-12-06)

## Context

An MCP-capable agent needs a small surface over the Gateway: list Slices, ask a question over the context and read the public Receipt (ADR-0010, ADR-0011, ADR-0012). A Member pays for its own queries from its Budget Wallet, so the wallet's key is the Member's own credential and must not be held by Context402. The Gateway's address is an Owner's business, not a constant in the client.

## Decision

- The MCP server is a local stdio process beside the agent, in its own `mcp/` package. It holds the Member's Budget Wallet key only in its environment (`HEDERA_PRIVATE_KEY`, DER) and never sends it to the Gateway; every Gateway request is signed with that key (ADR-0010).
- The Gateway base URL is the origin of the Owner's `agent-endpoint[mcp]` ENS text record, resolved on Sepolia. Nothing is hard-coded. `GATEWAY_URL` is a local-development override only.
- Tools: `list_slices` (signed catalog read), `query_context` (signed query, pays a 402 Capped Quote from the Budget Wallet and retries the identical body) and `get_receipt` (Hedera mirror node, with a HashScan link).
- `MAX_QUOTE_HBAR` (default 1 ℏ) is a hard ceiling: the server refuses to pay a larger Capped Quote and says so. The wallet's balance remains the Member's overall spending limit.
- A rejected Access Check is returned as an error with its reason and HashScan link; it never results in a payment.

## Consequences

- The Member's key stays on the Member's machine; Context402 cannot spend for it, and a compromised MCP process is bounded by the wallet balance and the quote ceiling.
- The MCP server needs Sepolia RPC access and Hedera mirror-node access; ENS lag is the same as the Gateway's (ADR-0010).
- Every paid query settles on Hedera before the tool returns, so a query takes seconds.
- A missing `agent-endpoint[mcp]` record is a configuration error for the Owner, not a fallback to another endpoint.
