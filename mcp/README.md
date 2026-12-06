# Context402 MCP server

A local [MCP](https://modelcontextprotocol.io) server that lets any MCP-capable agent use Context402 with a Member's Budget Wallet: list Slices, ask a question over an Owner's context, and read the public Receipt.

It runs beside the agent over stdio. The Budget Wallet key never leaves the machine, and the Gateway URL is discovered from the Owner's ENS record `agent-endpoint[mcp]` (Sepolia), not hard-coded.

## Tools

| Tool | What it does |
| --- | --- |
| `list_slices` | Lists the Slices the Budget Wallet's Role may read (and its Role). Call it first. |
| `query_context` | Asks a question. Signs it with the Budget Wallet, pays the x402 Capped Quote from that wallet, returns the answer, citations, Steps, charge, Refund, payout and Receipt link. |
| `get_receipt` | Reads a Receipt from the Hedera mirror node and returns it with a HashScan link. |

`query_context` refuses to pay a Capped Quote above `MAX_QUOTE_HBAR` (default 1 ℏ). A rejected Access Check returns its reason and HashScan link without payment.

## Setup

```sh
npm --prefix mcp install
```

Configure it in your MCP client with environment variables. Placeholders only — never commit real keys.

### Claude Desktop

Edit `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "context402": {
      "command": "npx",
      "args": ["tsx", "/absolute/path/to/Context402/mcp/src/server.ts"],
      "env": {
        "CONTEXT402_OWNER": "demo.context402.eth",
        "HEDERA_ACCOUNT_ID": "0.0.1234567",
        "HEDERA_PRIVATE_KEY": "<DER-encoded private key of the Budget Wallet>",
        "SEPOLIA_RPC_URL": "https://sepolia.example-rpc.invalid/<key>",
        "MAX_QUOTE_HBAR": "1"
      }
    }
  }
}
```

### Claude Code

```sh
claude mcp add context402 \
  --env CONTEXT402_OWNER=demo.context402.eth \
  --env HEDERA_ACCOUNT_ID=0.0.1234567 \
  --env HEDERA_PRIVATE_KEY="<DER-encoded private key of the Budget Wallet>" \
  --env SEPOLIA_RPC_URL="https://sepolia.example-rpc.invalid/<key>" \
  -- npx tsx /absolute/path/to/Context402/mcp/src/server.ts
```

Or add the same `mcpServers` object to `.mcp.json` in a project.

### Environment

| Variable | Required | Meaning |
| --- | --- | --- |
| `CONTEXT402_OWNER` | yes | Owner ENS name, e.g. `demo.context402.eth`. |
| `HEDERA_ACCOUNT_ID` | yes | The Budget Wallet's Hedera account (`0.0.x`). |
| `HEDERA_PRIVATE_KEY` | yes | The Budget Wallet's DER-encoded private key. Keep it in the MCP client's env, never in this repository. |
| `SEPOLIA_RPC_URL` | no | Sepolia RPC endpoint for the ENS lookup (a public default is used if unset). |
| `MIRROR_NODE_URL` | no | Mirror node API, default `https://testnet.mirrornode.hedera.com/api/v1`. |
| `HASHSCAN_NETWORK` | no | HashScan network for transaction links, default `testnet`. |
| `MAX_QUOTE_HBAR` | no | Hard ceiling per Capped Quote in HBAR, default `1`. |
| `GATEWAY_URL` | no | Local-development override for the discovered Gateway origin. Must be `https` unless it is `localhost`/`127.0.0.1`. Unset in normal use. |

## Run directly

```sh
CONTEXT402_OWNER=demo.context402.eth \
HEDERA_ACCOUNT_ID=0.0.1234567 \
HEDERA_PRIVATE_KEY="<DER-encoded private key>" \
npm --prefix mcp start
```

The process speaks MCP on stdin/stdout; logs go to stderr.

## Development

```sh
npm --prefix mcp run typecheck
npm --prefix mcp test
```

Tests run against a local fake Gateway and a fake ENS lookup; no network, x402 payment or real HBAR is involved.
