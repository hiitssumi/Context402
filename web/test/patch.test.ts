import { describe, expect, it } from "vitest";
import type { Slice } from "../src/api.js";
import { draftOf, slicePatch } from "../src/patch.js";
import { fromDateTimeLocal, toDateTimeLocal } from "../src/date.js";

const slice: Slice = {
  id: "00000000-0000-4000-8000-000000000000",
  title: "Expense policy",
  tags: ["ops", "finance"],
  visibility: "published",
  source: "notion",
  sourceUrl: "https://www.notion.so/expenses",
  // Deliberately not minute-aligned: the datetime-local input cannot represent the seconds.
  sourceUpdatedAt: "2026-12-01T10:00:45.678Z",
  demo: false,
};

describe("slicePatch", () => {
  it("sends nothing for an untouched draft, even when the stored date has seconds", () => {
    expect(slicePatch(slice, draftOf(slice))).toBeNull();
  });

  it("treats whitespace-only tag edits as no change", () => {
    const draft = { ...draftOf(slice), tags: " ops ,  finance " };
    expect(slicePatch(slice, draft)).toBeNull();
  });

  it("sends only tags when only the tags changed", () => {
    const draft = { ...draftOf(slice), tags: "ops, finance, board" };
    expect(slicePatch(slice, draft)).toEqual({ tags: ["ops", "finance", "board"] });
  });

  it("sends only visibility when only visibility changed", () => {
    const draft = { ...draftOf(slice), visibility: "private" as const };
    expect(slicePatch(slice, draft)).toEqual({ visibility: "private" });
  });

  it("sends the date only when the date input actually changed", () => {
    const changed = new Date(2026, 11, 2, 9, 15);
    const draft = { ...draftOf(slice), sourceUpdatedAt: toDateTimeLocal(changed.toISOString()) };
    expect(slicePatch(slice, draft)).toEqual({ sourceUpdatedAt: fromDateTimeLocal(draft.sourceUpdatedAt) });
  });

  it("never rewrites the stored timestamp through the browser timezone on an untouched draft", () => {
    // The stored value has seconds and a Z offset; draftOf truncates it to local minutes.
    const untouched = draftOf(slice);
    expect(untouched.sourceUpdatedAt).toBe(toDateTimeLocal(slice.sourceUpdatedAt));
    expect(slicePatch(slice, untouched)).toBeNull();
  });

  it("sends every changed field together", () => {
    const changed = new Date(2026, 11, 3, 8, 45);
    const draft = {
      tags: "board",
      visibility: "private" as const,
      sourceUpdatedAt: toDateTimeLocal(changed.toISOString()),
    };
    expect(slicePatch(slice, draft)).toEqual({
      tags: ["board"],
      visibility: "private",
      sourceUpdatedAt: fromDateTimeLocal(draft.sourceUpdatedAt),
    });
  });

  it("does not clear a stored date (clearing is not supported yet)", () => {
    const draft = { ...draftOf(slice), sourceUpdatedAt: "" };
    expect(slicePatch(slice, draft)).toBeNull();
  });

  it("sends no empty date for a Slice that never had one", () => {
    const noDate: Slice = { ...slice, sourceUpdatedAt: null };
    expect(slicePatch(noDate, draftOf(noDate))).toBeNull();
  });
});
