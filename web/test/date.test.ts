import { describe, expect, it } from "vitest";
import { fromDateTimeLocal, toDateTimeLocal } from "../src/date.js";

describe("source dates", () => {
  it("round-trips an RFC 3339 timestamp through the datetime-local value", () => {
    const local = new Date(2026, 11, 1, 10, 30);
    const rfc = local.toISOString();
    expect(toDateTimeLocal(rfc)).toBe("2026-12-01T10:30");
    expect(fromDateTimeLocal("2026-12-01T10:30")).toBe(rfc);
  });

  it("truncates non-minute-aligned timestamps to the input's minute precision", () => {
    const local = new Date(2026, 11, 1, 10, 30, 45, 678);
    expect(toDateTimeLocal(local.toISOString())).toBe("2026-12-01T10:30");
    expect(fromDateTimeLocal("2026-12-01T10:30")).toBe(new Date(2026, 11, 1, 10, 30).toISOString());
  });

  it("does not turn a seconds-precision UTC timestamp into a shifted local value", () => {
    const rfc = new Date(2026, 11, 1, 10, 30, 45, 678).toISOString();
    expect(toDateTimeLocal(rfc)).toBe("2026-12-01T10:30");
    expect(toDateTimeLocal(rfc)).not.toContain("45");
  });

  it("treats missing or invalid dates as unset", () => {
    expect(toDateTimeLocal(null)).toBe("");
    expect(toDateTimeLocal("not a date")).toBe("");
    expect(fromDateTimeLocal("")).toBeUndefined();
    expect(fromDateTimeLocal("not a date")).toBeUndefined();
  });
});
