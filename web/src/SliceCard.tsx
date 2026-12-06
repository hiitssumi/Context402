import { type FormEvent, useEffect, useState } from "react";
import type { Slice, SlicePatch, Visibility } from "./api.js";
import { describeError, when } from "./format.js";
import { draftOf, slicePatch, type Draft } from "./patch.js";
import { httpUrl } from "./url.js";

interface Props {
  slice: Slice;
  onSave: (slice: Slice, patch: SlicePatch) => Promise<Slice>;
  onError: (message: string) => void;
  onUnchanged: () => void;
}

/** One Slice with its own inline edit draft; only changed fields reach the Gateway. */
export function SliceCard({ slice, onSave, onError, onUnchanged }: Props) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(slice));
  const [saving, setSaving] = useState(false);

  // A saved Slice comes back as a new object; show its stored values.
  useEffect(() => setDraft(draftOf(slice)), [slice]);

  const edit = (patch: Partial<Draft>) => setDraft((prev) => ({ ...prev, ...patch }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const patch = slicePatch(slice, draft);
    if (!patch) return onUnchanged();
    setSaving(true);
    try {
      await onSave(slice, patch);
    } catch (err) {
      onError(describeError(err));
    } finally {
      setSaving(false);
    }
  }

  const sourceHref = httpUrl(slice.sourceUrl);

  return (
    <li className="slice">
      <div className="slice-head">
        <h3>{slice.title}</h3>
        <span className={`badge ${slice.visibility}`}>{slice.visibility === "published" ? "Published" : "Private"}</span>
        <span className="badge source">{slice.source}</span>
        {slice.demo && <span className="badge">demo</span>}
      </div>
      <dl className="meta">
        <div>
          <dt>Source</dt>
          <dd>
            {sourceHref ? (
              <a href={sourceHref} target="_blank" rel="noopener noreferrer">
                {slice.sourceUrl}
              </a>
            ) : (
              (slice.sourceUrl ?? "pasted text")
            )}
          </dd>
        </div>
        <div>
          <dt>Source date</dt>
          <dd>{when(slice.sourceUpdatedAt)}</dd>
        </div>
      </dl>

      <form className="edit" onSubmit={submit}>
        <div className="field">
          <label htmlFor={`tags-${slice.id}`}>Tags (comma separated)</label>
          <input
            id={`tags-${slice.id}`}
            value={draft.tags}
            onChange={(event) => edit({ tags: event.target.value })}
            placeholder="ops, finance"
            autoComplete="off"
          />
        </div>
        <div className="field">
          <label htmlFor={`visibility-${slice.id}`}>Visibility</label>
          <select
            id={`visibility-${slice.id}`}
            value={draft.visibility}
            onChange={(event) => edit({ visibility: event.target.value as Visibility })}
          >
            <option value="private">Private</option>
            <option value="published">Published</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor={`date-${slice.id}`}>Source date</label>
          <input
            id={`date-${slice.id}`}
            type="datetime-local"
            value={draft.sourceUpdatedAt}
            onChange={(event) => edit({ sourceUpdatedAt: event.target.value })}
          />
          {slice.sourceUpdatedAt && !draft.sourceUpdatedAt && (
            <small className="hint">Clearing a source date is not supported yet; save a new date instead.</small>
          )}
        </div>
        <button type="submit" disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </button>
      </form>
    </li>
  );
}
