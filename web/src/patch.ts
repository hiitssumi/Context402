import type { Slice, SlicePatch, Visibility } from "./api.js";
import { fromDateTimeLocal, toDateTimeLocal } from "./date.js";

/** The editable Slice fields as the inline edit form holds them. */
export interface Draft {
  tags: string;
  visibility: Visibility;
  sourceUpdatedAt: string;
}

export const parseTags = (raw: string): string[] =>
  raw
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);

/** The form draft for a Slice. Tags become text; the date becomes a datetime-local value. */
export const draftOf = (slice: Slice): Draft => ({
  tags: slice.tags.join(", "),
  visibility: slice.visibility,
  sourceUpdatedAt: toDateTimeLocal(slice.sourceUpdatedAt),
});

const sameTags = (a: string[], b: string[]) => a.length === b.length && a.every((tag, i) => tag === b[i]);

/**
 * The PATCH body for a draft: only fields that differ from the Slice (ADR-0004, ADR-0017).
 * The source date is compared as the datetime-local text, not as an instant: the input has
 * minute precision and the browser's timezone, so an untouched input must never rewrite a
 * stored timestamp (e.g. Notion's `lastEditedTime`) through that lossy round trip.
 */
export function slicePatch(slice: Slice, draft: Draft): SlicePatch | null {
  const patch: SlicePatch = {};

  const tags = parseTags(draft.tags);
  if (!sameTags(tags, slice.tags)) patch.tags = tags;

  if (draft.visibility !== slice.visibility) patch.visibility = draft.visibility;

  if (draft.sourceUpdatedAt !== toDateTimeLocal(slice.sourceUpdatedAt)) {
    const date = fromDateTimeLocal(draft.sourceUpdatedAt);
    // Clearing is not supported by the Gateway; leave the stored date alone.
    if (date) patch.sourceUpdatedAt = date;
  }

  return Object.keys(patch).length ? patch : null;
}
