import { describe, expect, it } from "vitest";
import { canonicalRequest as gatewayCanonicalRequest } from "../../gateway/src/signing.js";
import { canonicalRequest } from "../src/signing.js";

// Contract test for the Owner dashboard's signing module (web/src/signing.ts): it must produce
// the exact canonical string the Gateway verifies (ADR-0004, ADR-0017). This lives in web/test
// so the Gateway's CI job does not need the web package; `viem` is the only runtime import.

const PATH = "/v1/owners/demo.context402.eth/slices";
const NOW = 1_765_000_000;

describe("web signing module vs the Gateway", () => {
  it.each([
    ["GET", PATH, ""],
    ["POST", PATH, JSON.stringify({ title: "Meals", text: "Up to 40 USD" })],
    ["PATCH", "/v1/slices/abc", JSON.stringify({ tags: ["ops"] })],
    ["POST", `${PATH}?x=1`, "héllo ✓ 世界"],
  ])("builds the same canonical string as the Gateway for %s %s", (method, path, body) => {
    expect(canonicalRequest(method, path, body, NOW)).toBe(gatewayCanonicalRequest(method, path, body, NOW));
  });

  it("matches a fixed known vector for a bodyless GET", () => {
    // sha256("") = e3b0c442... ; the literal pins the ADR-0004 string independently of both modules.
    expect(gatewayCanonicalRequest("GET", PATH, "", NOW)).toBe(
      `GET|${PATH}|e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855|${NOW}`,
    );
    expect(canonicalRequest("GET", PATH, "", NOW)).toBe(
      `GET|${PATH}|e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855|${NOW}`,
    );
  });
});
