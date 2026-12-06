import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { afterEach, describe, expect, it } from "vitest";
import { createServer } from "../src/server.js";
import { json, startFakeGateway, testContext, type FakeGateway } from "./helpers.js";

const open: { fake: FakeGateway; server: McpServer; client: Client }[] = [];

async function connect(gateway: FakeGateway) {
  const { ctx } = testContext(gateway.url, { retryDelayMs: 0 });
  const server = createServer(ctx);
  const client = new Client({ name: "test-agent", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  open.push({ fake: gateway, server, client });
  return client;
}

afterEach(async () => {
  await Promise.all(
    open.splice(0).map(async ({ fake, server, client }) => {
      await client.close();
      await server.close();
      await fake.close();
    }),
  );
});

describe("MCP server over the SDK transport", () => {
  it("lists the three Context402 tools", async () => {
    const client = await connect(await startFakeGateway((_req, res) => json(res, 200, { slices: [] })));

    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name).sort()).toEqual(["get_receipt", "list_slices", "query_context"]);
  });

  it("returns isError with the message when a tool fails", async () => {
    const client = await connect(await startFakeGateway((_req, res) => json(res, 500, { error: "catalog is down" })));

    const result = await client.callTool({ name: "list_slices", arguments: {} });

    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: "text", text: "Catalog request failed: catalog is down" }]);
  });
});
