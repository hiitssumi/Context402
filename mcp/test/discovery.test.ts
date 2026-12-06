import { normalize } from "viem/ens";
import { describe, expect, it } from "vitest";
import { discoverGatewayBase } from "../src/discovery.js";

describe("discoverGatewayBase", () => {
  it("reads agent-endpoint[mcp] for the Owner's normalized name and uses its origin", async () => {
    const lookups: [string, string][] = [];
    const base = await discoverGatewayBase("Demo.Context402.eth", async (name, key) => {
      lookups.push([name, key]);
      return "https://gateway.example/v1/owners/demo/mcp";
    });
    expect(lookups).toEqual([[normalize("Demo.Context402.eth"), "agent-endpoint[mcp]"]]);
    expect(base).toBe("https://gateway.example");
  });

  it("fails with a clear error when the Owner has no agent-endpoint[mcp] record", async () => {
    await expect(discoverGatewayBase("demo.context402.eth", async () => null)).rejects.toThrow(/agent-endpoint\[mcp\]/);
  });

  it("refuses an ENS-derived endpoint that is not https", async () => {
    await expect(discoverGatewayBase("demo.context402.eth", async () => "http://gateway.example")).rejects.toThrow(/https/);
  });

  it("uses GATEWAY_URL as a local-dev override without an ENS lookup", async () => {
    let looked = false;
    const base = await discoverGatewayBase(
      "demo.context402.eth",
      async () => {
        looked = true;
        return null;
      },
      "http://127.0.0.1:4021/some/path",
    );
    expect(base).toBe("http://127.0.0.1:4021");
    expect(looked).toBe(false);
  });

  it("allows http on localhost only for the GATEWAY_URL override", async () => {
    expect(await discoverGatewayBase("demo.context402.eth", async () => null, "http://localhost:4021")).toBe("http://localhost:4021");
    await expect(discoverGatewayBase("demo.context402.eth", async () => null, "http://gateway.example")).rejects.toThrow(/https/);
  });
});
