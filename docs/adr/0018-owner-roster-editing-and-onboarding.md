# 0018 — Owner-signed Roster edits, builders-signed onboarding

Status: accepted (2026-12-06)

## Context

Part 1 of the Owner dashboard (`web/`, ADR-0017) reads Slices and edits Slice fields through the Gateway. Roles and the Roster are not Gateway state: they are ENS records (ADR-0001, ADR-0009), so changing them means writing to Sepolia from the browser. A new Owner also needs a name, but the builders' wallet holds `context402.eth`; the Owner cannot create its own name.

## Decision

- **The Owner wallet signs every Roster edit.** `web/src/roster-chain.ts` builds a viem wallet client over the injected wallet; `setRecords` writes only changed owner/Member text records, and `createSubname` creates missing Member names under the Owner name. The connected wallet must be the name's current holder; the app checks `getOwner` before the first transaction. No key or session exists in the app.
- **The builders' wallet signs onboarding.** `chain/scripts/onboard.ts` (`npm run onboard -- <label> <ownerAddress>`) creates `<label>.context402.eth` with its own UserRegistry, writes the default records, grants the Owner wallet the ENS roles it needs, and transfers the name token with the registry's `unsafeTransfer` (the root registry is not emancipated, so `safeTransferFrom` would revert) after reading the post-role-grant token ID.
- **Role grants:** the Owner gets `ROLE_SET_TEXT` on the shared PermissionedResolver (to edit its records) and `ROLE_REGISTRAR` on the root of its own UserRegistry (to create Member names there). Member names the Owner creates carry the same name roles `publish.ts` gives names it owns. The builders keep the root and the resolver admin roles.
- **Minimal writes:** Role JSON is canonical (Roles and tags sorted) and `context402-members` is sorted, so reordering in the UI writes nothing. Only changed text records are sent; one transaction per name. Removing a Member only removes its label from `context402-members`; its ENS name is left in place.
- **Gateway stays read-only.** It re-reads the Roster on its existing 60s cache, so a removed Member loses access within that window (covered by `gateway/test/access.test.ts`).

## Consequences

- The Owner wallet needs Sepolia ETH for its own edits; onboarding pays for creating the name and the default records.
- The shared resolver's `ROLE_SET_TEXT` is not scoped per name, so a granted Owner can write text records on other names at the resolver level. This is the ADR-0009 shared-resolver trade-off; per-name resolver scoping is future work.
- Onboarding is run by the builders, not by the Owner; the dashboard shows a hint with the exact command when the connected wallet does not hold the entered name.
- Deletion of a Member's ENS name is not part of this decision; the Roster record is the source of access.
