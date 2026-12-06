import { describe, expect, it } from "vitest";
import { canonicalRequest } from "../src/canonical.js";

const BODY = '{"owner":"demo.context402.eth","question":"How much annual leave?"}';

describe("canonical request golden vector", () => {
  it("keeps ADR-0004's literal signing string (gateway/test/canonical-vector.test.ts asserts the same literal)", () => {
    expect(canonicalRequest("POST", "/v1/query", BODY, 1_800_000_000)).toBe(
      "POST|/v1/query|27fcb7555cf3a2605224b4e5365de683ef96ba0b03fe1e85cbc683dda48697a7|1800000000",
    );
  });
});
