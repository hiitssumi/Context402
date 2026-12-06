import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import type { OwnerWallet } from "@/lib/ens";
import { gateway, type Slice, type Visibility } from "@/lib/gateway";

const byTitle = (slices: Slice[]) => [...slices].sort((a, b) => a.title.localeCompare(b.title));
const splitTags = (s: string) => s.split(",").map((t) => t.trim()).filter(Boolean);
/** RFC 3339 → the yyyy-mm-dd a date input shows, and back (midnight UTC). */
const toDate = (iso: string | null) => (iso ? iso.slice(0, 10) : "");
const fromDate = (d: string) => (d ? `${d}T00:00:00Z` : undefined);

function VisibilitySelect({ value, onChange, id }: { value: Visibility; onChange: (v: Visibility) => void; id?: string }) {
  return (
    <select id={id} className="border-input h-9 rounded-md border bg-transparent px-2 text-sm" value={value} onChange={(e) => onChange(e.target.value as Visibility)}>
      <option value="private">Private</option>
      <option value="published">Published</option>
    </select>
  );
}

export function SlicesPanel({ wallet, owner }: { wallet: OwnerWallet; owner: string }) {
  const [slices, setSlices] = useState<Slice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sign = useMemo(() => ({ address: wallet.account.address, signMessage: (a: { message: string }) => wallet.signMessage(a) }), [wallet]);

  const load = useCallback(async () => {
    setError(null);
    try {
      const { slices } = await gateway<{ slices: Slice[] }>(sign, "GET", `/v1/owners/${owner}/slices`);
      setSlices(byTitle(slices));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [owner, sign]);
  useEffect(() => void load(), [load]);

  return (
    <div className="space-y-6">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Your Slices</CardTitle>
        </CardHeader>
        <CardContent>
          {slices === null ? (
            <p className="text-muted-foreground text-sm">Loading…</p>
          ) : slices.length === 0 ? (
            <p className="text-muted-foreground text-sm">No Slices yet. Paste one below.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Title</TableHead>
                  <TableHead>Tags</TableHead>
                  <TableHead>Visibility</TableHead>
                  <TableHead>Source date</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {slices.map((s) => (
                  <SliceRow key={s.id} slice={s} onSave={async (update) => {
                      // The Gateway returns the updated Slice: no second signed read (and wallet prompt) needed.
                      const updated = await gateway<Slice>(sign, "PATCH", `/v1/slices/${s.id}`, update);
                      setSlices((all) => all && all.map((x) => (x.id === updated.id ? updated : x)));
                    }} />
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <PasteForm
        onSubmit={async (body) => {
          const { slice } = await gateway<{ slice: Slice }>(sign, "POST", `/v1/owners/${owner}/slices`, body);
          setSlices((all) => byTitle([...(all ?? []), slice]));
        }}
      />
    </div>
  );
}

function SliceRow({ slice, onSave }: { slice: Slice; onSave: (update: object) => Promise<unknown> }) {
  const [tags, setTags] = useState(slice.tags.join(", "));
  const [visibility, setVisibility] = useState(slice.visibility);
  const [date, setDate] = useState(toDate(slice.sourceUpdatedAt));
  const [state, setState] = useState<"idle" | "saving" | string>("idle");
  // A source date can be changed but not removed (the Gateway keeps the Owner's last claim).
  const dateChanged = date !== "" && date !== toDate(slice.sourceUpdatedAt);
  const dirty = tags !== slice.tags.join(", ") || visibility !== slice.visibility || dateChanged;

  async function save() {
    setState("saving");
    try {
      // Only what changed: an untouched date keeps the Owner's exact timestamp.
      await onSave({ tags: splitTags(tags), visibility, ...(dateChanged ? { sourceUpdatedAt: fromDate(date) } : {}) });
      setState("idle");
    } catch (e) {
      setState((e as Error).message);
    }
  }

  return (
    <TableRow>
      <TableCell className="font-medium">
        {slice.title} <Badge variant="outline">{slice.source}</Badge>
        {slice.demo && <Badge variant="secondary">demo</Badge>}
        {state !== "idle" && state !== "saving" && <p className="text-destructive text-xs">{state}</p>}
      </TableCell>
      <TableCell>
        <Input aria-label={`Tags of ${slice.title}`} value={tags} onChange={(e) => setTags(e.target.value)} />
      </TableCell>
      <TableCell>
        <VisibilitySelect value={visibility} onChange={setVisibility} />
      </TableCell>
      <TableCell>
        <Input aria-label={`Source date of ${slice.title}`} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </TableCell>
      <TableCell>
        <Button size="sm" disabled={!dirty || state === "saving"} onClick={save}>
          {state === "saving" ? "Saving…" : "Save"}
        </Button>
      </TableCell>
    </TableRow>
  );
}

function PasteForm({ onSubmit }: { onSubmit: (body: object) => Promise<unknown> }) {
  const [title, setTitle] = useState("");
  const [tags, setTags] = useState("");
  const [visibility, setVisibility] = useState<Visibility>("private");
  const [date, setDate] = useState("");
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "saving" | string>("idle");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("saving");
    try {
      await onSubmit({ title, text, tags: splitTags(tags), visibility, sourceUpdatedAt: fromDate(date) });
      setTitle("");
      setTags("");
      setText("");
      setDate("");
      setState("idle");
    } catch (e) {
      setState((e as Error).message);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Paste a Slice</CardTitle>
      </CardHeader>
      <CardContent>
        <form className="grid gap-4" onSubmit={submit}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="paste-title">Title</Label>
              <Input id="paste-title" value={title} onChange={(e) => setTitle(e.target.value)} required />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="paste-tags">Tags (comma separated)</Label>
              <Input id="paste-tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="handbook, ops" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="paste-visibility">Visibility</Label>
              <VisibilitySelect id="paste-visibility" value={visibility} onChange={setVisibility} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="paste-date">Source last changed</Label>
              <Input id="paste-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="paste-text">Text (Markdown)</Label>
            <Textarea id="paste-text" rows={8} value={text} onChange={(e) => setText(e.target.value)} required />
          </div>
          {state !== "idle" && state !== "saving" && <p className="text-destructive text-sm">{state}</p>}
          <Button type="submit" className="justify-self-start" disabled={state === "saving" || !title.trim() || !text.trim()}>
            {state === "saving" ? "Uploading…" : "Upload"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
