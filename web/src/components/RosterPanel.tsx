import { useCallback, useEffect, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ownerContracts, readRoster, sendRosterOp, type OwnerWallet } from "@/lib/ens";
import { planRosterEdit, rosterProblems, type Member, type RosterOp, type RosterState } from "@/lib/roster";

/** The editor's form of a Role: tags and quota as typed. */
interface RoleRow {
  name: string;
  tags: string;
  quota: string;
}

const toRows = (s: RosterState): RoleRow[] =>
  Object.entries(s.roles).map(([name, r]) => ({ name, tags: r.tags.join(", "), quota: r.quota === undefined ? "" : String(r.quota) }));

function toState(roles: RoleRow[], members: Member[]): RosterState {
  return {
    roles: Object.fromEntries(
      roles.map((r) => [r.name.trim(), { tags: r.tags.split(",").map((t) => t.trim()).filter(Boolean), ...(r.quota.trim() === "" ? {} : { quota: Number(r.quota) }) }]),
    ),
    members: members.map((m) => ({ ...m, label: m.label.trim(), hederaAccount: m.hederaAccount.trim() })),
  };
}

function describe(op: RosterOp): string {
  if (op.kind === "create") return `Create Member name ${op.label}`;
  if (op.kind === "delete") return `Delete Member name ${op.label}`;
  return `Set ${Object.keys(op.texts).join(", ")} on ${op.name}`;
}

export function RosterPanel({ wallet, owner }: { wallet: OwnerWallet; owner: string }) {
  const [published, setPublished] = useState<RosterState | null>(null);
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [rolesProblem, setRolesProblem] = useState<string | undefined>();
  const [progress, setProgress] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);

  /** Re-reads what ENS holds; `resetForm` also throws away the editor's changes. */
  const load = useCallback(async (resetForm = true) => {
    setError(null);
    try {
      const { rolesProblem, ...state } = await readRoster(owner);
      setPublished(state);
      setRolesProblem(rolesProblem);
      if (resetForm) {
        setRoles(toRows(state));
        setMembers(state.members);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }, [owner]);
  useEffect(() => void load(), [load]);

  if (!published) return <p className="text-muted-foreground text-sm">{error ?? "Reading your Roster from ENS…"}</p>;

  const desired = toState(roles, members);
  const duplicateRole = new Set(roles.map((r) => r.name.trim())).size !== roles.length;
  const problems = [...(duplicateRole ? ["two Roles have the same name"] : []), ...rosterProblems(desired)];
  const ops = problems.length ? [] : planRosterEdit(owner, published, desired);
  const roleNames = Object.keys(desired.roles).filter(Boolean);

  async function save() {
    setError(null);
    setSaving(true);
    setProgress([]);
    try {
      const where = await ownerContracts(owner);
      for (const op of ops) {
        setProgress((p) => [...(p ?? []), `${describe(op)}: waiting for your wallet…`]);
        const hash = await sendRosterOp(wallet, op, where);
        setProgress((p) => [...p!.slice(0, -1), `${describe(op)}: done (${hash.slice(0, 10)}…)`]);
      }
      await load();
    } catch (e) {
      setError((e as Error).message);
      // Some writes may have landed: re-read ENS, keeping the edits, so a retry plans only what is still missing.
      await load(false);
    } finally {
      setSaving(false);
    }
  }

  const updateRole = (i: number, patch: Partial<RoleRow>) => setRoles(roles.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const updateMember = (i: number, patch: Partial<Member>) => setMembers(members.map((m, j) => (j === i ? { ...m, ...patch } : m)));

  return (
    <div className="space-y-6">
      {rolesProblem && (
        <Alert variant="destructive">
          <AlertDescription>{rolesProblem}</AlertDescription>
        </Alert>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Roles</CardTitle>
          <CardDescription>A Role reads the Private Slices that carry one of its tags. Quota is queries per period; leave empty for none.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Tags (comma separated)</TableHead>
                <TableHead>Quota</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {roles.map((r, i) => (
                <TableRow key={i}>
                  <TableCell>
                    <Input aria-label="Role name" value={r.name} onChange={(e) => updateRole(i, { name: e.target.value })} />
                  </TableCell>
                  <TableCell>
                    <Input aria-label={`Tags of Role ${r.name}`} value={r.tags} onChange={(e) => updateRole(i, { tags: e.target.value })} />
                  </TableCell>
                  <TableCell className="w-28">
                    <Input aria-label={`Quota of Role ${r.name}`} inputMode="numeric" value={r.quota} onChange={(e) => updateRole(i, { quota: e.target.value })} />
                  </TableCell>
                  <TableCell>
                    <Button variant="ghost" size="sm" aria-label={`Remove Role ${r.name}`} onClick={() => setRoles(roles.filter((_, j) => j !== i))}>
                      Remove
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Button variant="outline" size="sm" onClick={() => setRoles([...roles, { name: "", tags: "", quota: "" }])}>
            Add Role
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Members</CardTitle>
          <CardDescription>
            Each Member gets a name under {owner} carrying their Hedera account (Budget Wallet) and Role. A removed Member loses access within about a minute.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Hedera account</TableHead>
                <TableHead>Role</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((m, i) => (
                <TableRow key={i}>
                  <TableCell>
                    <div className="flex items-center gap-1">
                      <Input aria-label="Member name" value={m.label} onChange={(e) => updateMember(i, { label: e.target.value })} />
                      <span className="text-muted-foreground text-xs whitespace-nowrap">.{owner}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Input aria-label={`Hedera account of ${m.label}`} placeholder="0.0.1234" value={m.hederaAccount} onChange={(e) => updateMember(i, { hederaAccount: e.target.value })} />
                  </TableCell>
                  <TableCell>
                    <select
                      aria-label={`Role of ${m.label}`}
                      className="border-input h-9 rounded-md border bg-transparent px-2 text-sm"
                      value={m.role}
                      onChange={(e) => updateMember(i, { role: e.target.value })}
                    >
                      <option value="">Choose…</option>
                      {roleNames.map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </TableCell>
                  <TableCell>
                    <Button variant="ghost" size="sm" aria-label={`Remove Member ${m.label}`} onClick={() => setMembers(members.filter((_, j) => j !== i))}>
                      Remove
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Button variant="outline" size="sm" onClick={() => setMembers([...members, { label: "", hederaAccount: "", role: "" }])}>
            Add Member
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Save to ENS</CardTitle>
          <CardDescription>Your wallet signs one Sepolia transaction per change below.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {problems.length > 0 ? (
            <Alert variant="destructive">
              <AlertTitle>Fix these first</AlertTitle>
              <AlertDescription>
                <ul className="list-disc pl-4">
                  {problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : ops.length === 0 ? (
            <p className="text-muted-foreground text-sm">No changes.</p>
          ) : (
            <ol className="list-decimal pl-5 text-sm">
              {ops.map((op, i) => (
                <li key={i}>{describe(op)}</li>
              ))}
            </ol>
          )}
          {progress && (
            <ul className="text-sm">
              {progress.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <div className="flex gap-2">
            <Button disabled={ops.length === 0 || saving} onClick={save}>
              {saving ? "Saving…" : `Sign and save ${ops.length || ""} change${ops.length === 1 ? "" : "s"}`}
            </Button>
            <Button variant="ghost" disabled={saving} onClick={() => void load()}>
              Discard
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
