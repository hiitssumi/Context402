import { useEffect, useState } from "react";
import { describeError, shortAddress } from "./format.js";
import {
  addMember,
  addRole,
  memberName,
  parseTags,
  planIsEmpty,
  removeMember,
  removeRole,
  saveRoster,
  tagsText,
  type CurrentRoster,
  type Role,
  type Roster,
  type RosterTx,
} from "./roster.js";
import { etherscanTx, readRoster, rosterWriter, walletHoldsName } from "./roster-chain.js";
import type { Wallet } from "./wallet.js";

interface Props {
  owner: string;
  wallet: Wallet;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
  onOnboarding: (message: string | null) => void;
}

interface NewMember {
  label: string;
  account: string;
  role: string;
}

const EMPTY_MEMBER: NewMember = { label: "", account: "", role: "" };

/** Reads and edits an Owner's Roles and Roster, signing the ENS writes with its wallet. */
export function RosterEditor({ owner, wallet, onError, onNotice, onOnboarding }: Props) {
  const [current, setCurrent] = useState<CurrentRoster | null>(null);
  const [draft, setDraft] = useState<Roster | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notOwner, setNotOwner] = useState(false);
  const [txs, setTxs] = useState<RosterTx[]>([]);
  const [newMember, setNewMember] = useState<NewMember>(EMPTY_MEMBER);
  // Bumped when rows are added, removed, loaded or saved so uncontrolled tag/quota inputs remount.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    setCurrent(null);
    setDraft(null);
    setTxs([]);
    setNotOwner(false);
    setNewMember(EMPTY_MEMBER);
    setVersion((v) => v + 1);
  }, [owner, wallet.address]);

  function onboardingHint(): string {
    return `This wallet does not hold ${owner}. If you do not have an Owner name yet, ask the builders to onboard you: cd chain && npm run onboard -- your-label ${wallet.address}`;
  }

  async function load(silent = false) {
    if (!wallet.provider) {
      onError("Reconnect the wallet so the dashboard can read ENS.");
      return;
    }
    setLoading(true);
    setNotOwner(false);
    try {
      const holds = await walletHoldsName(wallet.provider, owner, wallet.address);
      if (!holds) {
        setCurrent(null);
        setDraft(null);
        setNotOwner(true);
        onOnboarding(onboardingHint());
        return;
      }
      onOnboarding(null);
      const roster = await readRoster(wallet.provider, owner);
      setCurrent(roster);
      setDraft({
        roles: roster.roles,
        members: roster.members.map((member) => ({
          label: member.label,
          hederaAccount: member.hederaAccount ?? "",
          role: member.role ?? "",
        })),
      });
      setVersion((v) => v + 1);
      if (!silent) {
        const members = roster.members.length;
        onNotice(`Loaded ${roster.roles.length} Role${roster.roles.length === 1 ? "" : "s"} and ${members} Member${members === 1 ? "" : "s"}.`);
      }
    } catch (err) {
      onError(describeError(err));
    } finally {
      setLoading(false);
    }
  }

  function editRoles(change: (roster: Roster) => Roster) {
    setDraft((roster) => (roster ? change(roster) : roster));
  }

  function updateRole(index: number, patch: Partial<Role>) {
    editRoles((roster) => ({
      ...roster,
      roles: roster.roles.map((role, i) => (i === index ? { ...role, ...patch } : role)),
    }));
  }

  function changeRoleName(index: number, name: string) {
    editRoles((roster) => {
      const from = roster.roles[index].name;
      return {
        roles: roster.roles.map((role, i) => (i === index ? { ...role, name } : role)),
        members: roster.members.map((member) => (member.role === from ? { ...member, role: name } : member)),
      };
    });
  }

  function addNewMember() {
    if (!draft) return;
    const role = newMember.role || draft.roles[0]?.name || "";
    editRoles((roster) => addMember(roster, { label: newMember.label, hederaAccount: newMember.account, role }));
    setNewMember(EMPTY_MEMBER);
  }

  async function save() {
    if (!wallet.provider || !current || !draft) return;
    setSaving(true);
    setTxs([]);
    try {
      const plan = await saveRoster(rosterWriter(wallet.provider, wallet.address), owner, current, draft, (tx) => {
        setTxs((all) => {
          const at = all.findIndex((item) => item.hash === tx.hash);
          return at === -1 ? [...all, tx] : all.map((item, i) => (i === at ? tx : item));
        });
      });

      if (planIsEmpty(plan)) {
        onNotice("No changes to save.");
        return;
      }
      await load(true);
      const writes = plan.ownerWrites.length + plan.memberChanges.reduce((n, change) => n + (change.create ? 1 : 0) + (change.texts.length ? 1 : 0), 0);
      onNotice(`Saved Roles and Roster to ENS in ${writes} transaction${writes === 1 ? "" : "s"}.`);
    } catch (err) {
      onError(describeError(err));
    } finally {
      setSaving(false);
    }
  }

  const roleNames = draft?.roles.map((role) => role.name) ?? [];

  return (
    <section className="card" aria-labelledby="roster-heading">
      <div className="section-head">
        <h2 id="roster-heading">Roles &amp; Roster</h2>
        <span className="count">Roles and Roster live in ENS, signed by your wallet</span>
      </div>

      {!current && (
        <>
          <p className="hint">
            Read <code>context402-roles</code>, <code>context402-members</code> and each Member name from Sepolia, then edit them here.
          </p>
          <button type="button" onClick={() => load()} disabled={loading}>
            {loading ? "Loading…" : "Load Roles & Roster"}
          </button>
        </>
      )}

      {notOwner && <p className="hint">This wallet does not hold {owner}. Ask the builders to onboard you.</p>}

      {current && draft && (
        <div className="roster">
          <div className="section-head">
            <h3>Roles</h3>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                editRoles(addRole);
                setVersion((v) => v + 1);
              }}
            >
              Add Role
            </button>
          </div>

          {draft.roles.length === 0 && <p className="hint">No Roles yet. Add one before saving.</p>}
          <ul className="roles">
            {draft.roles.map((role, index) => (
              <RoleRow
                key={`${version}-${index}`}
                role={role}
                onName={(name) => changeRoleName(index, name)}
                onTags={(tags) => updateRole(index, { tags })}
                onQuota={(quota) => updateRole(index, { quota })}
                onRemove={() => {
                  editRoles((roster) => removeRole(roster, role.name));
                  setVersion((v) => v + 1);
                }}
              />
            ))}
          </ul>

          <div className="section-head">
            <h3>Members</h3>
            <span className="count">{draft.members.length} on the Roster</span>
          </div>

          {draft.members.length === 0 ? (
            <p className="hint">No Members yet. Add one below.</p>
          ) : (
            <ul className="members">
              {draft.members.map((member, index) => (
                <li className="member" key={`${version}-${member.label}-${index}`}>
                  <div className="member-head">
                    <strong>{member.label || "(missing label)"}</strong>
                    <code>{memberName(owner, member.label)}</code>
                    <button type="button" className="secondary" onClick={() => editRoles((roster) => removeMember(roster, member.label))}>
                      Remove
                    </button>
                  </div>
                  <div className="edit">
                    <div className="field">
                      <label htmlFor={`account-${index}`}>Hedera account</label>
                      <input
                        id={`account-${index}`}
                        value={member.hederaAccount}
                        onChange={(event) =>
                          editRoles((roster) => ({
                            ...roster,
                            members: roster.members.map((m, i) => (i === index ? { ...m, hederaAccount: event.target.value } : m)),
                          }))
                        }
                        placeholder="0.0.123456"
                        spellCheck={false}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`role-${index}`}>Role</label>
                      <select
                        id={`role-${index}`}
                        value={member.role}
                        onChange={(event) =>
                          editRoles((roster) => ({
                            ...roster,
                            members: roster.members.map((m, i) => (i === index ? { ...m, role: event.target.value } : m)),
                          }))
                        }
                      >
                        <option value="">Choose a Role</option>
                        {roleNames.map((name) => (
                          <option key={name} value={name}>
                            {name || "(unnamed Role)"}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <form
            className="add-member"
            onSubmit={(event) => {
              event.preventDefault();
              addNewMember();
            }}
          >
            <h3>Add Member</h3>
            <div className="row">
              <div className="field">
                <label htmlFor="new-member-label">Label</label>
                <input
                  id="new-member-label"
                  value={newMember.label}
                  onChange={(event) => setNewMember({ ...newMember, label: event.target.value })}
                  placeholder="alice"
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
              <div className="field">
                <label htmlFor="new-member-account">Hedera account</label>
                <input
                  id="new-member-account"
                  value={newMember.account}
                  onChange={(event) => setNewMember({ ...newMember, account: event.target.value })}
                  placeholder="0.0.123456"
                  spellCheck={false}
                />
              </div>
              <div className="field">
                <label htmlFor="new-member-role">Role</label>
                <select
                  id="new-member-role"
                  value={newMember.role}
                  onChange={(event) => setNewMember({ ...newMember, role: event.target.value })}
                >
                  <option value="">Choose a Role</option>
                  {roleNames.map((name) => (
                    <option key={name} value={name}>
                      {name || "(unnamed Role)"}
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" className="secondary">
                Add Member
              </button>
            </div>
          </form>

          <div className="save-row">
            <button type="button" onClick={save} disabled={saving || loading}>
              {saving ? "Saving to ENS…" : "Save Roles & Roster"}
            </button>
            <span className="hint">Only changed records are written. Removed Members lose access within the Gateway's 60s cache.</span>
          </div>

          {txs.length > 0 && (
            <ul className="txs" aria-live="polite">
              {txs.map((tx) => (
                <li key={tx.hash}>
                  <span className={`badge ${tx.status}`}>{tx.status}</span>
                  <span>{tx.label}</span>
                  <a href={etherscanTx(tx.hash)} target="_blank" rel="noopener noreferrer">
                    {tx.hash.slice(0, 10)}…{tx.hash.slice(-6)}
                  </a>
                </li>
              ))}
            </ul>
          )}

          <p className="hint">
            Signed in as <code>{shortAddress(wallet.address)}</code>. The Owner wallet signs each ENS transaction on Sepolia.
          </p>
        </div>
      )}
    </section>
  );
}

interface RoleRowProps {
  role: Role;
  onName: (name: string) => void;
  onTags: (tags: string[]) => void;
  onQuota: (quota: number | undefined) => void;
  onRemove: () => void;
}

function RoleRow({ role, onName, onTags, onQuota, onRemove }: RoleRowProps) {
  return (
    <li className="role">
      <div className="row">
        <div className="field">
          <label>Role name</label>
          <input value={role.name} onChange={(event) => onName(event.target.value)} placeholder="employee" spellCheck={false} />
        </div>
        <div className="field grow">
          <label>Slice tags (comma-separated)</label>
          <input
            defaultValue={tagsText(role.tags)}
            onChange={(event) => onTags(parseTags(event.target.value))}
            placeholder="handbook, ops"
            spellCheck={false}
          />
        </div>
        <div className="field narrow">
          <label>Query Quota / day</label>
          <input
            defaultValue={role.quota === undefined ? "" : String(role.quota)}
            onChange={(event) => onQuota(event.target.value.trim() === "" ? undefined : Number(event.target.value))}
            placeholder="unlimited"
            inputMode="numeric"
          />
        </div>
        <button type="button" className="secondary" onClick={onRemove}>
          Remove
        </button>
      </div>
    </li>
  );
}
