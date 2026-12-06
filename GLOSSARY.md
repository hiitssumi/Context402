# Context402

The context layer for x402: Owners upload their context, agents pay per query to use it, and Context402 sells the engineering of retrieving, composing, and governing that context, with a public receipt for every paid query.

## Parties

**Owner**:
A person or organization whose context is stored on Context402. Controls its Slices, Roles, and Roster through its Owner wallet, which also holds its ENS name.
_Avoid_: Org, tenant, customer, company, space

**Member**:
Any wallet an Owner has granted a Role: a person's wallet or a single agent's wallet. Pays for its own queries.
_Avoid_: Employee (as a generic term), user, seat

**Role**:
An access level the Owner defines for itself: a name, the Slice tags it may read, and an optional Query Quota. Context402 knows no Role names.
_Avoid_: Permission level, tier

**Roster**:
An Owner's published mapping of Members to Roles. The only source of a caller's Role.
_Avoid_: Directory, ACL

**Budget Wallet**:
The Hedera account a Member pays from. Its balance is the Member's spending limit.
_Avoid_: Employee wallet, allowance

**Outside Agent**:
Any buyer not on an Owner's Roster. Sees only that Owner's Published Slices.
_Avoid_: External customer, public user

**Gateway**:
Context402's own service and Hedera account: takes payment for every query, does the context work, and pays its own network costs.
_Avoid_: Desk, server, platform, bot

## Context

**Slice**:
One unit of an Owner's context with its own access tags, source, and the time that source last changed (as asserted by the Owner).
_Avoid_: Document, memory

**Chunk**:
A retrievable piece of a Slice. Access is decided per Slice; Chunks inherit it.
_Avoid_: Fragment, passage

**Private Slice**:
A Slice readable only by Members whose Role allows its tags. Invisible to Outside Agents.
_Avoid_: Org Slice, internal doc

**Published Slice**:
A Slice the Owner has opened to Outside Agents.
_Avoid_: Public slice, free slice

## Queries and money

**Access Check**:
The decision of whether a caller may read a Slice, made before any price is quoted. A rejected Access Check costs the caller nothing and is publicly recorded.
_Avoid_: Auth, gate

**Query Quota**:
The number of paid queries each Member of a Role may make per UTC day, enforced by the Access Check and counted only once a payment settles (ADR-0014).
_Avoid_: Spend cap, rate limit

**Step**:
One unit of metered work while fulfilling a query: a Chunk fetch or an inference call. A query's price is the sum of its Steps.
_Avoid_: Tool call (in pricing talk), hop

**Capped Quote**:
The most a query may cost, paid upfront before it runs. Unused value is refunded once the query finishes; a query that hits the cap returns a partial answer and is not refunded.
_Avoid_: Estimate, deposit

**Refund**:
The on-chain return of a Capped Quote's unused value to the payer, skipped when smaller than the transfer fee.

**Receipt**:
The public, on-ledger record of one paid query: what was asked, the Steps taken, the price and any Refund, the source and freshness claims, and the settlement.
_Avoid_: Proof, log, invoice

**Qualifying Revenue**:
Query payments from accounts neither controlled nor funded by the builders.
_Avoid_: Revenue (unqualified), sales
