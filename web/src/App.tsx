import { useState } from "react";
import { isAddressEqual } from "viem";
import { RosterPanel } from "@/components/RosterPanel";
import { SlicesPanel } from "@/components/SlicesPanel";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { connectWallet, holderOf, type OwnerWallet } from "@/lib/ens";

const ROOT = import.meta.env.VITE_ENS_ROOT || "context402.eth";

export default function App() {
  const [wallet, setWallet] = useState<OwnerWallet | null>(null);
  const [nameInput, setNameInput] = useState(() => new URLSearchParams(location.search).get("owner") ?? localStorage.getItem("owner") ?? "");
  const [owner, setOwner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(task: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await task();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const open = () =>
    run(async () => {
      const label = nameInput.trim().toLowerCase();
      const name = label.endsWith(`.${ROOT}`) ? label : `${label}.${ROOT}`;
      const holder = await holderOf(name);
      if (!holder) throw new Error(`${name} doesn't exist yet. Ask the Context402 team to onboard you (npm run onboard).`);
      if (!isAddressEqual(holder, wallet!.account.address)) throw new Error(`This wallet doesn't hold ${name} (it's held by ${holder}).`);
      localStorage.setItem("owner", name);
      setOwner(name);
    });

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Context402 Owner dashboard</h1>
          <p className="text-muted-foreground text-sm">Your Slices, Roles and Members. Roster changes are signed by your wallet and written to ENS (Sepolia).</p>
        </div>
        {wallet ? (
          <code className="text-sm">{wallet.account.address}</code>
        ) : (
          <Button disabled={busy} onClick={() => run(async () => setWallet(await connectWallet()))}>
            Connect wallet
          </Button>
        )}
      </header>

      {error && (
        <Alert variant="destructive">
          <AlertTitle>Something went wrong</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {wallet && !owner && (
        <form
          className="flex items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            open();
          }}
        >
          <div className="grid flex-1 gap-1.5">
            <Label htmlFor="owner">Your Owner name</Label>
            <Input id="owner" placeholder={`acme or acme.${ROOT}`} value={nameInput} onChange={(e) => setNameInput(e.target.value)} />
          </div>
          <Button type="submit" disabled={busy || !nameInput.trim()}>
            Open
          </Button>
        </form>
      )}

      {wallet && owner && (
        <Tabs defaultValue="slices">
          <div className="flex items-center justify-between">
            <TabsList>
              <TabsTrigger value="slices">Slices</TabsTrigger>
              <TabsTrigger value="roster">Roles &amp; Members</TabsTrigger>
            </TabsList>
            <span className="text-sm font-medium">{owner}</span>
          </div>
          <TabsContent value="slices" keepMounted>
            <SlicesPanel wallet={wallet} owner={owner} />
          </TabsContent>
          <TabsContent value="roster" keepMounted>
            <RosterPanel wallet={wallet} owner={owner} />
          </TabsContent>
        </Tabs>
      )}
    </main>
  );
}
