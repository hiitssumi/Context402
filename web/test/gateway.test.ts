import { verifyMessage } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { describe, expect, it } from "vitest";
import { canonicalRequest as gatewayCanonical } from "../../gateway/src/signing";
import { canonicalRequest, signedHeaders } from "../src/lib/gateway";

describe("canonicalRequest", () => {
  it("builds the exact string the Gateway verifies (ADR-0004), with and without a body", async () => {
    const body = JSON.stringify({ title: "Handbook", tags: ["ops"], text: "héllo" });
    expect(await canonicalRequest("post", "/v1/owners/acme.context402.eth/slices", body, 1765000000)).toBe(
      gatewayCanonical("post", "/v1/owners/acme.context402.eth/slices", body, 1765000000),
    );
    expect(await canonicalRequest("GET", "/v1/owners/acme.context402.eth/slices", "", 5)).toBe(gatewayCanonical("GET", "/v1/owners/acme.context402.eth/slices", "", 5));
  });
});

describe("signedHeaders", () => {
  it("signs with the Owner wallet so the Gateway's EIP-191 check passes", async () => {
    const owner = privateKeyToAccount(generatePrivateKey());
    const headers = await signedHeaders(owner, "PATCH", "/v1/slices/abc", '{"tags":["hr"]}', 1765000000);
    expect(headers["x-c402-address"]).toBe(owner.address);
    expect(headers["x-c402-ts"]).toBe("1765000000");
    const message = gatewayCanonical("PATCH", "/v1/slices/abc", '{"tags":["hr"]}', 1765000000);
    expect(await verifyMessage({ address: owner.address, message, signature: headers["x-c402-sig"] as `0x${string}` })).toBe(true);
  });
});
