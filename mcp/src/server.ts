import { pathToFileURL } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { loadConfig } from "./config.js";
import { discoverGatewayBase } from "./discovery.js";
import { sepoliaEnsText } from "./ens.js";
import { getReceipt, listSlices, queryContext, ToolError, type GatewayContext } from "./gateway.js";
import { x402HederaPayer } from "./payer.js";
import { hederaRequestSigner } from "./signer.js";

/** The MCP surface. Marketable name first, when-to-use second. */
export function createServer(ctx: GatewayContext): McpServer {
  const server = new McpServer({ name: "context402", version: "0.1.0" });

  server.registerTool(
    "list_slices",
    {
      title: "List Slices",
      description:
        "List the context Slices the configured Budget Wallet may read from this Context402 Owner, plus its Role. Call this first to see what context is available before asking a question.",
      inputSchema: {},
    },
    () => run(() => listSlices(ctx)),
  );

  server.registerTool(
    "query_context",
    {
      title: "Query context",
      description:
        "Ask a question over the Owner's context. Signs the request with the Budget Wallet and, if the Gateway asks for payment, pays the x402 Capped Quote from that wallet (refused above MAX_QUOTE_HBAR). Returns the answer, citations, Steps, charge, Refund, payout and the public Receipt link.",
      inputSchema: {
        question: z.string().min(1).describe("The question to answer from the Owner's context."),
        maxSteps: z.number().int().min(1).max(20).optional().describe("Most Steps the query may take (1..20). The Capped Quote is maxSteps × 0.05 ℏ; the Gateway defaults to 10."),
      },
    },
    ({ question, maxSteps }) => run(() => queryContext(ctx, { question, maxSteps })),
  );

  server.registerTool(
    "get_receipt",
    {
      title: "Get Receipt",
      description:
        "Read the public on-ledger Receipt of a paid query from the Hedera mirror node (topic id and sequence come from query_context). Use it to verify what was asked, charged and refunded, and to get a HashScan link.",
      inputSchema: {
        topicId: z.string().min(1).describe("HCS topic id of the Receipt, e.g. 0.0.1234."),
        sequence: z.number().int().min(1).describe("Sequence number of the Receipt message on that topic."),
      },
    },
    ({ topicId, sequence }) => run(() => getReceipt(ctx, { topicId, sequence })),
  );

  return server;
}

/** One MCP tool call: JSON on success, the tool's own message on a refusal or Gateway error. */
async function run(work: () => Promise<unknown>) {
  try {
    return { content: [{ type: "text" as const, text: JSON.stringify(await work(), null, 2) }] };
  } catch (error) {
    const text = error instanceof ToolError || error instanceof Error ? error.message : String(error);
    return { isError: true, content: [{ type: "text" as const, text }] };
  }
}

export async function main(): Promise<void> {
  const config = loadConfig();
  const baseUrl = await discoverGatewayBase(config.owner, sepoliaEnsText(config.sepoliaRpcUrl), config.gatewayUrl);
  const ctx: GatewayContext = {
    baseUrl,
    owner: config.owner,
    signer: hederaRequestSigner(config.account, config.privateKeyDer, Date.now),
    payer: x402HederaPayer(config.account, config.privateKeyDer),
    fetch,
    maxQuoteTinybars: config.maxQuoteTinybars,
    mirrorUrl: config.mirrorUrl,
  };
  await createServer(ctx).connect(new StdioServerTransport());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
