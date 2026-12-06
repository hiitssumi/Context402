import { type FormEvent } from "react";

interface Props {
  ens: string;
  onEnsChange: (value: string) => void;
  onLoad: () => void;
  loading: boolean;
  address: string;
}

/** The Owner ENS form: the signed-in wallet must hold this name. */
export function OwnerForm({ ens, onEnsChange, onLoad, loading, address }: Props) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onLoad();
  };

  return (
    <form className="card owner" onSubmit={submit}>
      <h2>Owner</h2>
      <div className="row">
        <label htmlFor="owner-ens">Owner ENS name</label>
        <input
          id="owner-ens"
          value={ens}
          onChange={(event) => onEnsChange(event.target.value)}
          placeholder="demo.context402.eth"
          autoComplete="off"
          spellCheck={false}
        />
        <button type="submit" disabled={loading}>
          {loading ? "Loading…" : "Load Slices"}
        </button>
      </div>
      <p className="hint">
        Signed in as <code>{address}</code>. The Gateway only lists Slices when this address holds the ENS name.
      </p>
      <p className="hint">
        No Owner name yet? Ask the builders to onboard you with <code>cd chain && npm run onboard -- &lt;label&gt; &lt;your address&gt;</code>.
      </p>
    </form>
  );
}
