# 0014 — Query Quota: per Member, per UTC day, counted on settlement

Status: accepted (2026-12-06)

## Context

A Role may carry an optional `quota` in the Owner's `context402-roles` (GLOSSARY: "the number of queries a Role may make in a period"). The plan leaves the period and the unit open, and requires that unpaid quotes don't burn quota.

## Decision

- The quota is paid queries per Member account per Owner per UTC day. Roles without a `quota` are unlimited; a `quota` that isn't a whole number ≥ 0 (a numeric string like `"5"` counts) is ignored with a warning. Outside Agents have no Role, so no quota.
- Enforced in the Access Check: a Member at its quota gets 403 with an HCS rejection ("Query Quota of N per day used up") and no quote.
- Counted once the payment settles, on both `/v1/chunks` and `/v1/query`: unpaid, expired, invalid or unsettled quotes never count.
- Counts live in Gateway memory, like open quotes (ADR-0011): one Gateway instance (#7), and a restart forgets the day's counts. They move to the receipts table with the ledger (#11).

## Consequences

- Two requests quoted concurrently while one query short of the quota can both be paid, overshooting by the number in flight; the next request is refused.
