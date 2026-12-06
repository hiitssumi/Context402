import { type FormEvent, useState } from "react";
import { normalize } from "viem/ens";
import {
  GatewayError,
  createPasteSlice,
  listSlices,
  updateSlice,
  type Slice,
  type Visibility,
} from "./api.js";
import { GATEWAY_URL } from "./config.js";
import { fromDateTimeLocal, toDateTimeLocal } from "./date.js";
import { connectWallet, switchToSepolia, type Wallet } from "./wallet.js";

const SEPOLIA_CHAIN_ID = 11155111;

const parseTags = (raw: string) =>
  raw
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);

const describeError = (err: unknown): string => {
  if (err instanceof GatewayError) return `Gateway ${err.status}: ${err.message} — ${err.hint}`;
  return err instanceof Error ? err.message : String(err);
};

const shortAddress = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;

const when = (rfc3339: string | null) => (rfc3339 ? new Date(rfc3339).toLocaleString() : "not set");

interface Draft {
  tags: string;
  visibility: Visibility;
  sourceUpdatedAt: string;
}

const draftOf = (slice: Slice): Draft => ({
  tags: slice.tags.join(", "),
  visibility: slice.visibility,
  sourceUpdatedAt: toDateTimeLocal(slice.sourceUpdatedAt),
});

interface Upload {
  title: string;
  text: string;
  tags: string;
  visibility: Visibility;
  sourceUpdatedAt: string;
}

const EMPTY_UPLOAD: Upload = { title: "", text: "", tags: "", visibility: "private", sourceUpdatedAt: "" };

export default function App() {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [connecting, setConnecting] = useState(false);

  const [ownerInput, setOwnerInput] = useState("");
  const [owner, setOwner] = useState<string | null>(null);
  const [slices, setSlices] = useState<Slice[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);

  const [upload, setUpload] = useState<Upload>(EMPTY_UPLOAD);
  const [uploading, setUploading] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function disconnect() {
    setWallet(null);
    setOwner(null);
    setSlices(null);
    setDrafts({});
    setOwnerInput("");
    setUpload(EMPTY_UPLOAD);
    setError(null);
    setNotice(null);
  }

  async function onConnect() {
    setConnecting(true);
    setError(null);
    setNotice(null);
    try {
      setWallet(await connectWallet());
      setOwner(null);
      setSlices(null);
      setDrafts({});
    } catch (err) {
      setError(describeError(err));
    } finally {
      setConnecting(false);
    }
  }

  async function onSwitchChain() {
    setError(null);
    try {
      await switchToSepolia();
      setWallet(await connectWallet());
    } catch (err) {
      setError(describeError(err));
    }
  }

  async function onLoad(event: FormEvent) {
    event.preventDefault();
    if (!wallet) return;
    const raw = ownerInput.trim();
    if (!raw) {
      setError("Enter the ENS name your wallet holds.");
      return;
    }
    let name: string;
    try {
      name = normalize(raw);
    } catch {
      setError(`"${raw}" is not a valid ENS name.`);
      return;
    }

    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const list = await listSlices(GATEWAY_URL, name, wallet.signer);
      setOwner(name);
      setOwnerInput(name);
      setSlices(list);
      setDrafts(Object.fromEntries(list.map((slice) => [slice.id, draftOf(slice)])));
      setNotice(list.length ? `Loaded ${list.length} Slice${list.length === 1 ? "" : "s"}.` : "This Owner has no Slices yet.");
    } catch (err) {
      setOwner(null);
      setSlices(null);
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }

  async function onSave(slice: Slice) {
    if (!wallet) return;
    const draft = drafts[slice.id];
    if (!draft) return;
    const date = fromDateTimeLocal(draft.sourceUpdatedAt);
    setSavingId(slice.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateSlice(GATEWAY_URL, slice.id, wallet.signer, {
        tags: parseTags(draft.tags),
        visibility: draft.visibility,
        ...(date ? { sourceUpdatedAt: date } : {}),
      });
      setSlices((prev) => prev?.map((s) => (s.id === updated.id ? updated : s)) ?? null);
      setDrafts((prev) => ({ ...prev, [updated.id]: draftOf(updated) }));
      setNotice(`Saved "${updated.title}".`);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setSavingId(null);
    }
  }

  async function onUpload(event: FormEvent) {
    event.preventDefault();
    if (!wallet || !owner) return;
    const date = fromDateTimeLocal(upload.sourceUpdatedAt);
    setUploading(true);
    setError(null);
    setNotice(null);
    try {
      const { slice, chunks } = await createPasteSlice(GATEWAY_URL, owner, wallet.signer, {
        title: upload.title.trim(),
        text: upload.text,
        tags: parseTags(upload.tags),
        visibility: upload.visibility,
        ...(date ? { sourceUpdatedAt: date } : {}),
      });
      setSlices((prev) => (prev ? [...prev, slice] : [slice]));
      setDrafts((prev) => ({ ...prev, [slice.id]: draftOf(slice) }));
      setUpload(EMPTY_UPLOAD);
      setNotice(`Uploaded "${slice.title}" (${chunks} Chunk${chunks === 1 ? "" : "s"}).`);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setUploading(false);
    }
  }

  const wrongChain = wallet !== null && wallet.chainId !== SEPOLIA_CHAIN_ID;

  return (
    <div className="page">
      <header className="masthead">
        <div>
          <h1>Context402 Owner dashboard</h1>
          <p className="subtitle">Your Slices, your wallet. Every request is signed; there is no password.</p>
        </div>
        <div className="wallet">
          {wallet ? (
            <>
              <span className="pill" title={wallet.address}>
                {shortAddress(wallet.address)}
              </span>
              <button type="button" onClick={disconnect}>
                Disconnect
              </button>
            </>
          ) : (
            <button type="button" onClick={onConnect} disabled={connecting}>
              {connecting ? "Connecting…" : "Connect wallet"}
            </button>
          )}
        </div>
      </header>

      {wrongChain && (
        <div className="banner warn" role="status">
          Your wallet is on chain {wallet.chainId}. Context402 Owners' ENS names live on Sepolia.{" "}
          <button type="button" className="link" onClick={onSwitchChain}>
            Switch to Sepolia
          </button>
        </div>
      )}

      {error && (
        <div className="banner error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="banner ok" role="status">
          {notice}
        </div>
      )}

      {!wallet ? (
        <main className="empty">
          <h2>Connect your Owner wallet</h2>
          <p>
            Connect the wallet that holds your Owner ENS name. The dashboard only ever shows the Slices of that name — and only
            your signature can change them.
          </p>
        </main>
      ) : (
        <main>
          <form className="card owner" onSubmit={onLoad}>
            <h2>Owner</h2>
            <div className="row">
              <label htmlFor="owner-ens">Owner ENS name</label>
              <input
                id="owner-ens"
                value={ownerInput}
                onChange={(event) => setOwnerInput(event.target.value)}
                placeholder="demo.context402.eth"
                autoComplete="off"
                spellCheck={false}
              />
              <button type="submit" disabled={loading}>
                {loading ? "Loading…" : "Load Slices"}
              </button>
            </div>
            <p className="hint">
              Signed in as <code>{wallet.address}</code>. The Gateway only lists Slices when this address holds the ENS name.
            </p>
          </form>

          {slices && (
            <section className="card" aria-labelledby="slices-heading" aria-busy={loading}>
              <div className="section-head">
                <h2 id="slices-heading">Slices of {owner}</h2>
                <span className="count">
                  {slices.length} total · {slices.filter((s) => s.visibility === "published").length} published
                </span>
              </div>

              {slices.length === 0 ? (
                <p className="hint">No Slices yet. Paste some context below.</p>
              ) : (
                <ul className="slices">
                  {slices.map((slice) => {
                    const draft = drafts[slice.id] ?? draftOf(slice);
                    return (
                      <li key={slice.id} className="slice">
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
                              {slice.sourceUrl ? (
                                <a href={slice.sourceUrl} target="_blank" rel="noreferrer">
                                  {slice.sourceUrl}
                                </a>
                              ) : (
                                "pasted text"
                              )}
                            </dd>
                          </div>
                          <div>
                            <dt>Source date</dt>
                            <dd>{when(slice.sourceUpdatedAt)}</dd>
                          </div>
                        </dl>

                        <form
                          className="edit"
                          onSubmit={(event) => {
                            event.preventDefault();
                            void onSave(slice);
                          }}
                        >
                          <div className="field">
                            <label htmlFor={`tags-${slice.id}`}>Tags (comma separated)</label>
                            <input
                              id={`tags-${slice.id}`}
                              value={draft.tags}
                              onChange={(event) =>
                                setDrafts((prev) => ({ ...prev, [slice.id]: { ...draft, tags: event.target.value } }))
                              }
                              placeholder="ops, finance"
                              autoComplete="off"
                            />
                          </div>
                          <div className="field">
                            <label htmlFor={`visibility-${slice.id}`}>Visibility</label>
                            <select
                              id={`visibility-${slice.id}`}
                              value={draft.visibility}
                              onChange={(event) =>
                                setDrafts((prev) => ({
                                  ...prev,
                                  [slice.id]: { ...draft, visibility: event.target.value as Visibility },
                                }))
                              }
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
                              onChange={(event) =>
                                setDrafts((prev) => ({ ...prev, [slice.id]: { ...draft, sourceUpdatedAt: event.target.value } }))
                              }
                            />
                            {slice.sourceUpdatedAt && !draft.sourceUpdatedAt && (
                              <small className="hint">Clearing a source date is not supported yet; save a new date instead.</small>
                            )}
                          </div>
                          <button type="submit" disabled={savingId === slice.id}>
                            {savingId === slice.id ? "Saving…" : "Save"}
                          </button>
                        </form>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {owner && (
            <section className="card" aria-labelledby="upload-heading" aria-busy={uploading}>
              <h2 id="upload-heading">Paste a new Slice</h2>
              <form className="upload" onSubmit={onUpload}>
                <div className="field">
                  <label htmlFor="upload-title">Title</label>
                  <input
                    id="upload-title"
                    value={upload.title}
                    onChange={(event) => setUpload((prev) => ({ ...prev, title: event.target.value }))}
                    required
                  />
                </div>
                <div className="row">
                  <div className="field">
                    <label htmlFor="upload-tags">Tags (comma separated)</label>
                    <input
                      id="upload-tags"
                      value={upload.tags}
                      onChange={(event) => setUpload((prev) => ({ ...prev, tags: event.target.value }))}
                      placeholder="ops, finance"
                      autoComplete="off"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="upload-visibility">Visibility</label>
                    <select
                      id="upload-visibility"
                      value={upload.visibility}
                      onChange={(event) => setUpload((prev) => ({ ...prev, visibility: event.target.value as Visibility }))}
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
                      value={upload.sourceUpdatedAt}
                      onChange={(event) => setUpload((prev) => ({ ...prev, sourceUpdatedAt: event.target.value }))}
                    />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="upload-text">Text</label>
                  <textarea
                    id="upload-text"
                    rows={10}
                    value={upload.text}
                    onChange={(event) => setUpload((prev) => ({ ...prev, text: event.target.value }))}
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
          )}
        </main>
      )}

      <footer>
        Gateway <code>{GATEWAY_URL}</code> · Slices are stored by the Context402 Chunk service · ADR-0004 signing
      </footer>
    </div>
  );
}
