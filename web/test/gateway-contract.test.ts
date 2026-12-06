import { describe, expect, it } from "vitest";
import { canonicalRequest } from "../src/signing.js";

// Cross-package contract for the Owner dashboard's signing module (web/src/signing.ts): it must
// produce the exact canonical string the Gateway verifies (ADR-0004, ADR-0017). The vector is a
// literal shared with gateway/test/canonical-vector.test.ts, so no file in web/ imports gateway/.

interface Vector {
  name: string;
  method: string;
  path: string;
  body: string;
  ts: number;
  canonical: string;
}

const VECTORS: Vector[] = [
  {
    name: "bodyless GET with a query string",
    method: "GET",
    path: "/v1/owners/demo.context402.eth/slices?limit=2",
    body: "",
    ts: 1_765_000_000,
    canonical:
      "GET|/v1/owners/demo.context402.eth/slices?limit=2|e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855|1765000000",
  },
  {
    name: "POST with a non-ASCII JSON body and query string",
    method: "POST",
    path: "/v1/owners/demo.context402.eth/slices?x=1",
    body: '{"title":"Meals — café","text":"héllo ✓ 世界"}',
    ts: 1_765_000_001,
    canonical:
      "POST|/v1/owners/demo.context402.eth/slices?x=1|92168e90d8fce13991af5320f8612bdacffa1b42d0d68dd2dec16f106dadc395|1765000001",
  },
  {
    name: "PATCH with a non-ASCII JSON array body",
    method: "PATCH",
    path: "/v1/slices/abc",
    body: '{"tags":["ops","fiancé"]}',
    ts: 1_765_000_002,
    canonical:
      "PATCH|/v1/slices/abc|a8587c3bc98ca4b4bbebed3ae25403e92e357def18f199828c4a8ba04eaccd9f|1765000002",
  },
];

describe("web canonical request vector (shared with gateway)", () => {
  it.each(VECTORS)("$name", ({ method, path, body, ts, canonical }) => {
    expect(canonicalRequest(method, path, body, ts)).toBe(canonical);
  });

  it("upper-cases the method", () => {
    const [{ path, body, ts, canonical }] = VECTORS;
    expect(canonicalRequest("get", path, body, ts)).toBe(canonical);
  });
});
