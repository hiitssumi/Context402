import { useEffect, useRef, useState } from "react";
import { normalize } from "viem/ens";
import {
  createPasteSlice,
  listSlices,
  updateSlice,
  type PasteSlice,
  type Slice,
  type SlicePatch,
} from "./api.js";
import { GATEWAY_URL } from "./config.js";
import { SEPOLIA_CHAIN_ID, describeError, shortAddress } from "./format.js";
import { OwnerForm } from "./OwnerForm.js";
import { RosterEditor } from "./RosterEditor.js";
import { SliceCard } from "./SliceCard.js";
import { UploadForm } from "./UploadForm.js";
import { walletHoldsName } from "./roster-chain.js";
import { connectWallet, injectedWallet, switchToSepolia, watchWallet, type Wallet } from "./wallet.js";

const onboardingHint = (name: string, address: string) =>
  `This wallet does not hold ${name}. If you do not have an Owner name yet, ask the builders to onboard you: cd chain && npm run onboard -- your-label ${address}`;

export default function App() {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [connecting, setConnecting] = useState(false);

  const [ownerInput, setOwnerInput] = useState("");
  const [owner, setOwner] = useState<string | null>(null);
  const [slices, setSlices] = useState<Slice[] | null>(null);
  const [loading, setLoading] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [onboarding, setOnboarding] = useState<string | null>(null);

  const unsubscribeWallet = useRef<(() => void) | null>(null);
  useEffect(() => () => unsubscribeWallet.current?.(), []);

  function clearOwnerState() {
    setOwner(null);
    setSlices(null);
    setOwnerInput("");
    setError(null);
    setNotice(null);
    setOnboarding(null);
  }

  /** A wallet account or chain change invalidates everything signed by the old signer. */
  function onWalletChange(next: Wallet | null) {
    if (!next) {
      unsubscribeWallet.current?.();
      unsubscribeWallet.current = null;
    }
    setWallet(next);
    clearOwnerState();
    setNotice(next ? "Wallet account or network changed. Load your Slices again." : "Wallet disconnected.");
  }

  function adoptWallet(next: Wallet) {
    unsubscribeWallet.current?.();
    unsubscribeWallet.current = null;
    setWallet(next);
    const provider = injectedWallet();
    if (provider) unsubscribeWallet.current = watchWallet(provider, next, onWalletChange);
  }

  function disconnect() {
    unsubscribeWallet.current?.();
    unsubscribeWallet.current = null;
    setWallet(null);
    clearOwnerState();
  }

  async function onConnect() {
    setConnecting(true);
    setError(null);
    setNotice(null);
    try {
      adoptWallet(await connectWallet());
      clearOwnerState();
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
      adoptWallet(await connectWallet());
      clearOwnerState();
    } catch (err) {
      setError(describeError(err));
    }
  }

  async function onLoad() {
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
    setOnboarding(null);

    if (wallet.provider) {
      void walletHoldsName(wallet.provider, name, wallet.address)
        .then((holds) => setOnboarding(holds ? null : onboardingHint(name, wallet.address)))
        .catch(() => setOnboarding(null));
    }

    try {
      const list = await listSlices(GATEWAY_URL, name, wallet.signer);
      setOwner(name);
      setOwnerInput(name);
      setSlices(list);
      setNotice(list.length ? `Loaded ${list.length} Slice${list.length === 1 ? "" : "s"}.` : "This Owner has no Slices yet.");
    } catch (err) {
      setOwner(null);
      setSlices(null);
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }

  async function saveSlice(slice: Slice, patch: SlicePatch): Promise<Slice> {
    if (!wallet) throw new Error("Connect a wallet first.");
    setError(null);
    setNotice(null);
    const updated = await updateSlice(GATEWAY_URL, slice.id, wallet.signer, patch);
    setSlices((prev) => prev?.map((s) => (s.id === updated.id ? updated : s)) ?? null);
    setNotice(`Saved "${updated.title}".`);
    return updated;
  }

  async function createSlice(paste: PasteSlice) {
    if (!wallet || !owner) throw new Error("Connect a wallet and load an Owner first.");
    setError(null);
    setNotice(null);
    const result = await createPasteSlice(GATEWAY_URL, owner, wallet.signer, paste);
    setSlices((prev) => (prev ? [...prev, result.slice] : [result.slice]));
    return result;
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
      {onboarding && (
        <div className="banner warn" role="status">
          {onboarding}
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
          <OwnerForm ens={ownerInput} onEnsChange={setOwnerInput} onLoad={onLoad} loading={loading} address={wallet.address} />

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
                  {slices.map((slice) => (
                    <SliceCard
                      key={slice.id}
                      slice={slice}
                      onSave={saveSlice}
                      onError={(message) => setError(message)}
                      onUnchanged={() => {
                        setError(null);
                        setNotice("No changes to save.");
                      }}
                    />
                  ))}
                </ul>
              )}
            </section>
          )}

          {owner && (
            <UploadForm
              onCreate={createSlice}
              onError={(message) => setError(message)}
              onUploaded={(slice, chunks) =>
                setNotice(`Uploaded "${slice.title}" (${chunks} Chunk${chunks === 1 ? "" : "s"}).`)
              }
            />
          )}

          {owner && (
            <RosterEditor
              owner={owner}
              wallet={wallet}
              onError={(message) => setError(message)}
              onNotice={(message) => setNotice(message)}
              onOnboarding={setOnboarding}
            />
          )}
        </main>
      )}

      <footer>
        Gateway <code>{GATEWAY_URL}</code> · Slices are stored by the Context402 Chunk service · Roles and Roster are Owner-signed ENS writes · ADR-0004, ADR-0018
      </footer>
    </div>
  );
}
