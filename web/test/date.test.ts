import { describe, expect, it } from "vitest";
import { fromDateTimeLocal, toDateTimeLocal } from "../src/date.js";

describe("source dates", () => {
  it("round-trips an RFC 3339 timestamp through the datetime-local value", () => {
    const local = new Date(2026, 11, 1, 10, 30);
    const rfc = local.toISOString();
    expect(toDateTimeLocal(rfc)).toBe("2026-12-01T10:30");
    expect(fromDateTimeLocal("2026-12-01T10:30")).toBe(rfc);
  });

  it("treats missing or invalid dates as unset", () => {
    expect(toDateTimeLocal(null)).toBe("");
    expect(toDateTimeLocal("not a date")).toBe("");
    expect(fromDateTimeLocal("")).toBeUndefined();
    expect(fromDateTimeLocal("not a date")).toBeUndefined();
  });
});
