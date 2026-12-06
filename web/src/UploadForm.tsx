import { type FormEvent, useState } from "react";
import type { PasteSlice, Slice, Visibility } from "./api.js";
import { fromDateTimeLocal } from "./date.js";
import { describeError } from "./format.js";
import { parseTags } from "./patch.js";

interface UploadFormState {
  title: string;
  text: string;
  tags: string;
  visibility: Visibility;
  sourceUpdatedAt: string;
}

const EMPTY_UPLOAD: UploadFormState = { title: "", text: "", tags: "", visibility: "private", sourceUpdatedAt: "" };

interface Props {
  onCreate: (slice: PasteSlice) => Promise<{ slice: Slice; chunks: number }>;
  onError: (message: string) => void;
  onUploaded: (slice: Slice, chunks: number) => void;
}

/** Paste upload: owns its form state, resets on success. */
export function UploadForm({ onCreate, onError, onUploaded }: Props) {
  const [form, setForm] = useState<UploadFormState>(EMPTY_UPLOAD);
  const [uploading, setUploading] = useState(false);

  const edit = (patch: Partial<UploadFormState>) => setForm((prev) => ({ ...prev, ...patch }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const date = fromDateTimeLocal(form.sourceUpdatedAt);
    setUploading(true);
    try {
      const { slice, chunks } = await onCreate({
        title: form.title.trim(),
        text: form.text,
        tags: parseTags(form.tags),
        visibility: form.visibility,
        ...(date ? { sourceUpdatedAt: date } : {}),
      });
      setForm(EMPTY_UPLOAD);
      onUploaded(slice, chunks);
    } catch (err) {
      onError(describeError(err));
    } finally {
      setUploading(false);
    }
  }

  return (
    <section className="card" aria-labelledby="upload-heading" aria-busy={uploading}>
      <h2 id="upload-heading">Paste a new Slice</h2>
      <form className="upload" onSubmit={submit}>
        <div className="field">
          <label htmlFor="upload-title">Title</label>
          <input id="upload-title" value={form.title} onChange={(event) => edit({ title: event.target.value })} required />
        </div>
        <div className="row">
          <div className="field">
            <label htmlFor="upload-tags">Tags (comma separated)</label>
            <input
              id="upload-tags"
              value={form.tags}
              onChange={(event) => edit({ tags: event.target.value })}
              placeholder="ops, finance"
              autoComplete="off"
            />
          </div>
          <div className="field">
            <label htmlFor="upload-visibility">Visibility</label>
            <select
              id="upload-visibility"
              value={form.visibility}
              onChange={(event) => edit({ visibility: event.target.value as Visibility })}
            >
              <option value="private">Private</option>
              <option value="published">Published</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="upload-date">Source date (optional)</label>
            <input
              id="upload-date"
              type="datetime-local"
              value={form.sourceUpdatedAt}
              onChange={(event) => edit({ sourceUpdatedAt: event.target.value })}
            />
          </div>
        </div>
        <div className="field">
          <label htmlFor="upload-text">Text</label>
          <textarea
            id="upload-text"
            rows={10}
            value={form.text}
            onChange={(event) => edit({ text: event.target.value })}
            placeholder="# Heading&#10;Your context as text or markdown…"
            required
          />
          <small className="hint">Split into Chunks on headings; tags decide which Roles may read a Private Slice.</small>
        </div>
        <button type="submit" disabled={uploading}>
          {uploading ? "Uploading…" : "Upload Slice"}
        </button>
      </form>
    </section>
  );
}
