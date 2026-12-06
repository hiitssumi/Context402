# Context402 — interview brief for a coding agent

Hand this file to an AI coding agent **before** any plan or code. The agent should read it fully, interview Sachindra, confirm decisions, and only then write a build plan for his approval. This is **not** a build spec: do not invent endpoint shapes, schemas, package versions, or repo layouts here. Those belong in the plan you produce together, after the interview.

Written: Sat Dec 5, 2026, 20:03 IST (Asia/Calcutta).  
Submission deadline (verified, official): **Sun Dec 6, 2026, 22:30 IST**. Late submissions are not accepted.  
Sources of fact: `/workspace/agentic-markets/prize-map.md`, `context402.md`, `context402-brief.md`. Anything not in those files is marked unverified or is a recommended default, not a locked decision.

---

## 1. Role and instructions for the agent

You are helping Sachindra Singh (Gravity) finalize a build plan for Context402 at ETHGlobal Agentic Markets. You will implement later. You will not implement now.

**How to work**

1. Read this entire brief, and if you need a fact checked, read the source files named above. Do not scrape new prize rules unless Sachindra asks; if a source disagrees with this brief, prefer `prize-map.md` for official requirements and mark the conflict.
2. **Do not write application code, contracts, or a repo** until Sachindra has explicitly approved a written plan. Scaffolding, secret-scanning, or “just a hello world” counts as writing code. If you are itching to start, you are too early.
3. **Interview first.** Ask **one question at a time**, most important first (see the ordered list in section 5). Wait for the answer before asking the next. If Sachindra answers several at once, accept that and move to the next unanswered item.
4. For every open decision, **state your recommended default and why** (especially prize or deadline impact) before or with the question, so he can say “yes, default” quickly.
5. If an answer would break a hard constraint in section 7 or a prize requirement in section 6, say so immediately, propose a compliant alternative, and do not quietly invent a workaround (for example, do not suggest using Sachindra’s own wallets as “employee” revenue for Hedera Most Profitable).
6. After the interview, **read the decisions back** as a short locked list and wait for confirmation or corrections.
7. Then write the **final plan document** in the format in section 10. Show it to Sachindra. Revise until he approves. Only after that approval may you start building.
8. Keep the interview short. The deadline is close. Prefer defaults unless he has a strong preference. Do not reopen locked decisions unless he challenges one, in which case explain the prize or deadline cost and let him decide.
9. Speak plainly, builder to builder. No filler. Times you mention should be in IST (Asia/Calcutta) and labeled as such.

**Interview order (most important first)**

Ask these as questions, one at a time. The recommended default for each is in section 5.

1. Has every teammate been accepted and staked on the ETHGlobal Hacker Dashboard? If not, stop and deal with that before planning a build. This is still **unverified**.
2. Team size, who is coding, and how you should split work.
3. Who is the pilot organization, and can that party fund wallets that are not the builders’?
4. Confirm the three partner prizes (default below).
5. Confirm the demo story: inside-the-org employee access, plus one rejected intern query, plus at least one outside-agent purchase if you need more qualifying revenue.
6. MCP, HTTP API, or both for the weekend, and which you ship first.
7. How much “entire context” you will actually ingest this weekend.
8. How employee budget wallets will work (who holds keys, who funds them).
9. Pricing model (keep the default unless he cares).
10. Chains: Hedera testnet vs mainnet; Sepolia vs Base Sepolia for ENS and Bloxchain.
11. Storage and retrieval approach for the weekend.
12. Whether to attempt the Smartest DeFi stretch, and the Sunday 17:00 IST gate.
13. Whether to opt into Finalist judging.
14. Anything he wants locked that is not already listed (ENS name, language, hosting).

If he is short on time, ask 1–5 fully, then batch 6–14 as “say yes to all defaults, or tell me which to change.”

---

## 2. Context

**Who.** Sachindra Singh, building with Gravity (gravity.fast). Gravity’s useful edge is agents that do real work, not just retrieve embeddings.

**What.** ETHGlobal Agentic Markets, an online async hackathon. Official info pages describe it as an async hackathon; “online” and the Dec 3–10, 2026 dates come from secondary sources (CoinPower, ilmi). The official main event page was blocked when the prize map was fetched. The **submission deadline is verified** on official `/info` pages.

**Deadline.** Sunday Dec 6, 2026, 12:00 pm EST = 17:00 UTC = **Sun Dec 6, 2026, 22:30 IST**. No late entries. Aim to submit by **22:00 IST** that day.

**Build start.** CoinPower lists Dec 3, 2026, 17:00 UTC = Dec 3, 22:30 IST. That start time is **unverified** on the official main page. The team should use the Classic / From Scratch track: all work must start after the hackathon start; pre-existing project work is not eligible for partner prizes or Finalist.

**Applications.** Closed Dec 2, 2026, 22:30 IST (secondary source). Each member must be individually accepted and stake ETH (returned within about four weeks after submitting). **Unverified** whether the Gravity team is already accepted and staked. If not, participation may be impossible.

**Team size allowed.** 1–5. Actual Gravity team size is still **unverified**. Earlier planning assumed 2–3.

**Prizes.** At most **3 partner prizes** on the last step of the submission form. If one partner has multiple tracks, you can be eligible for all of that partner’s tracks and it still counts as **one** slot. Finalist is a separate category. Sponsor cash on the prizes page totals $28,500. Judging criteria (5): Technicality, Originality, Practicality, Usability, WOW factor. Partner prizes are judged asynchronously by partners. Finalist (optional) is live, 7 minutes (4 demo + 3 Q&A), typically the top ~20%. At most async events, most prizes go to projects that never reach live judging.

**Submission.** Hacker Dashboard: title, description, repo link, and a **2–4 minute demo video** (≥720p; no speed-up; no AI voiceover or TTS; no phone recording; no music-with-text instead of talking). Human voice. Version control with real history (large single commits or missing history may be disqualified). AI tools are allowed and must be documented; AI cannot build the whole project without meaningful human contribution; prompts and specs belong in the repo.

---

## 3. The idea and the two-sided framing

**One line.** An organization stores its context on Context402. Employees’ agents use that context for work through an MCP server or by calling a paid API, paying per call over x402 (Blocky402 on Hedera). The org can also publish some slices for outside agents to buy.

**Inside the org (the product).** The org is the customer of the platform. It stores official context on Context402’s servers. Employees’ agents query it through MCP or the HTTP API. Those agents pay per call from **org-funded budget wallets**, not from Sachindra’s wallets. Bloxchain guardrails give per-employee spend caps and access rules. The planned Bloxchain demo is one **allowed** query and one **rejected** query — for example an intern’s agent asking for board documents.

**Outside the org (optional, and prize-critical if the inside payers are not a third party).** The org may publish some slices (docs, pricing, API or status information) as a public, named, payable endpoint. Outside agents discover it via ENS, pay per query, and receive the slice plus an HCS provenance receipt.

**Why the two sides both matter for Hedera Most Profitable.** That track only counts revenue from counterparties **other than the builder**. Own wallets do not count. If the “org” and its “employees” are wallets the team set up for the demo, that inside-the-org revenue does **not** qualify. The clean fix: the pilot org is a **real third party** (another hackathon team, or a friendly startup) that funds its own employee budget wallets. Then even inside-the-org payments count. If you cannot get that, you still need at least one qualifying payment from a non-builder wallet, which is what the public published-slice path is for. Do not plan a demo that only shows the team paying itself.

**What the desk agent must also do.** Context402’s own agent has a Hedera account that **earns and spends**. It must pay for its own inference, data, or compute from that account, and show revenue and costs on a HashScan-backed ledger. A service that only receives payments fails Most Profitable.

---

## 4. Locked decisions

Do not reopen these unless Sachindra explicitly challenges one.

- **Product name and shape:** Context402, Official Context Desk, with the two-sided framing in section 3. Not a generic memory API, and not “charge the org for managing its own docs” using the builders’ wallets.
- **Payments:** x402 per call, settled through **Blocky402** on **Hedera** (facilitator supports testnet and mainnet; libs `@x402/fetch`, `@x402/hedera`, `@x402/core`).
- **Provenance:** each paid query writes an **HCS** provenance receipt the buyer can show later (query, price breakdown, source or freshness claims, settlement transaction).
- **Books:** a public **revenue and cost ledger** for the demo period, with transactions on **HashScan**. HCS traces are extra points, not a substitute for the HashScan ledger.
- **Desk costs:** the Context402 agent pays at least one real outbound inference or data cost from its own Hedera account.
- **Discovery:** **ENSv2** names that others can find, verify, and pay. Names registered on Sepolia or Mainnet and actually resolving. No hard-coded endpoints in the demo. A working live demo link (a video alone does not qualify for ENS). Use ENSIP-26 records (`agent-context`, `agent-endpoint` for MCP, A2A, or web) so ENS is not cosmetic.
- **Guardrails:** **Bloxchain** governed Account for spend caps and access rules, including the allowed-versus-rejected demo. Deploy on **Sepolia or Base Sepolia**. Hedera is **not** in Bloxchain’s official supported-network catalog (https://docs.bloxchain.app/introduction/supported-networks). A homemade Hedera deploy is likely ineligible because the prize asks for official deployment addresses. This is a two-chain demo; say that honestly.
- **Qualifying revenue:** must come from **non-builder** wallets. The intended path is a real third-party pilot org funding its own wallets. Reciprocal payments from other teams are fine; a second wallet the builders control is not.
- **Track:** Classic / From Scratch. Fresh public repo, real commit history as you go.
- **Stretch, not the starting build:** a Hedera treasury swap (planned venue: SaucerSwap, which is an idea seed on the prize page and **not re-confirmed** with Hedera) so the same Hedera slot can also claim Smartest DeFi. Attempt this only if the core demo is already qualifying. A context API, an HCS receipt, or an HBAR query payment is **not** a DeFi action.
- **Not in scope for the default weekend plan:** Uniswap prize, Tachi prize, variant C (stale-context SLA / rebate), deploying Uniswap or Bloxchain on Hedera, or building a full multi-tenant production admin.

The **intended** three partner prizes are Hedera (Most Profitable, plus Smartest DeFi only if the stretch ships), ENS, and ParticleCS Bloxchain — $13,750 in pools, or $20,750 if the stretch ships. Confirm this in the interview (section 5, question 4); do not silently switch to Uniswap or Tachi.

---

## 5. Open decisions

Ask these in the order in section 1. For each: give the options, the trade-off, the **recommended default**, and why it matters for prizes or the deadline. Record his answer in the plan.

### 5.1 Team size and roles

- **Options:** Solo; 2 people; 3 people; 4–5 (allowed, but coordination cost is high this late).
- **Trade-off:** More people help if they can work in parallel on Hedera money, ENS/demo surface, and Bloxchain plus recruitment. Extra people who need onboarding will burn the remaining hours.
- **Default:** 2–3 people, as in the earlier brief. If two: one person owns Hedera / x402 / ledger / desk spend; the other owns ENS, MCP or API surface, dashboard, video, and forms; **both** share recruitment of the pilot org and paying counterparties. If three: the third owns Bloxchain, access-rule demo, slice seeding, and counterparties.
- **Why it matters:** Finalist payouts jump at 3–5 people (1,000 USDC + 500 USDC travel each, vs 250 USDC + 250 travel for two). That is only relevant if you opt into Finalist and place. Partner prizes are per project, not per person.

### 5.2 Pilot organization and qualifying payers

- **Options:** (A) Another hackathon team uses Context402 as their org and funds employee wallets themselves. (B) A friendly startup or person outside the team does the same. (C) No third-party org; the team seeds a fictional org, and qualifying revenue comes only from outside agents buying published slices. (D) The team uses its own wallets as “employees” — this **fails** Most Profitable and must not be chosen for qualifying revenue.
- **Trade-off:** A and B make the inside-the-org story count as prize revenue and look more real. C still qualifies if you actually get outside payers, but the employee-budget story becomes a demo of capability, not qualifying revenue, and you must label it honestly. D is a prize fail.
- **Default:** A, with B as backup, and C as a parallel path you still build so you are not stuck if the pilot org falls through. Start asking other teams in Discord immediately, even during the interview.
- **Why it matters:** This is the usual way teams fail Most Profitable. Extra points if payers are **other teams’ agents**, not just humans clicking pay.

### 5.3 The three partner prizes

- **Options:** (A) Hedera + ENS + Bloxchain (intended). (B) Hedera + ENS + Uniswap. (C) Something that drops ENS or Hedera.
- **Trade-off:** A is the best fit for this product and is less crowded than Uniswap. B is a slightly larger cash headline if you also claim both Hedera tracks, but Uniswap is the most crowded track, needs a real Uniswap integration plus `FEEDBACK.md` and their feedback form, and would replace the Bloxchain slot. SaucerSwap on Hedera is not Uniswap (unverified with the sponsors; do not assume it counts). C is usually a downgrade.
- **Default:** A. Do not add Uniswap unless he has a natural swap on an EVM Uniswap deployment and is willing to drop Bloxchain.
- **Why it matters:** Max three partner slots. Hedera’s two cash tracks still cost only one slot, but only if you actually execute a DeFi action for Smartest DeFi.

### 5.4 Demo story

- **Options:** (A) Lead with inside-the-org: an employee agent pays, pulls official context via MCP or API, then an intern’s agent is rejected on board docs; close with an outside agent buying a published slice (and HashScan books). (B) Lead with the outside-agent purchase, treat the employee flow as a second beat. (C) Inside-only, no public slices.
- **Trade-off:** A matches the product he described and gives Bloxchain a crisp allowed/rejected story. B is safer for Most Profitable if the pilot org might still be the team. C is risky unless the pilot org is definitely a third party funding its own wallets.
- **Default:** A, but keep a public published slice in the build so you can fall back to B in the video if needed. Never C unless question 5.2 is already locked as A or B and the payers are confirmed.
- **Why it matters:** The video is 2–4 minutes. Judges need official-source provenance (the difference from ConduitX), live ENS resolution, HashScan earn-and-spend, and a Bloxchain reject, all in one pass.

### 5.5 MCP vs HTTP API first

- **Options:** (A) HTTP x402 API first, MCP wrapper that calls it second. (B) MCP first, HTTP as an implementation detail. (C) Both, equally, from hour one.
- **Trade-off:** x402 is an HTTP payment challenge; the money path is naturally an HTTP API. MCP is the employee-agent experience and a good ENS `agent-endpoint[mcp]` record. Doing both as peers in the first hours usually means neither is demoable in time.
- **Default:** A — ship a working paid HTTP API, then a thin MCP server in front of it so employee agents can use MCP in the demo. ENS can advertise both `agent-endpoint[web]` and `agent-endpoint[mcp]` if both are live.
- **Why it matters:** ENS wants names others can find and actually reach. Hedera wants a real paid call, not a mocked MCP tool. The payment rail is HTTP 402.

### 5.6 Context ingestion scope

- **Options:** (A) Seed a small official corpus by hand (two orgs or one pilot org; a few slices including a stale public FAQ, a mid policy, and a fresh scarce slice such as a rate card or board docs). (B) Real ingestion from a repo, Notion, Drive, or file upload for one pilot org, plus the seeded access-control slices. (C) Try to ingest an org’s “entire context” automatically this weekend.
- **Trade-off:** A is demoable and is enough to show official source, freshness, and access rules. B looks more like Gravity’s real-work story if ingestion is reliable. C will blow the deadline and still look unfinished.
- **Default:** A, with a simple upload or paste path if it is cheap (a light version of B). Do not attempt C.
- **Why it matters:** “Entire context on our servers” is the product vision. The hackathon demo only needs enough official slices to make access rules, pricing, and provenance visible. Judges will not reward a broken ingest pipeline.

### 5.7 Employee budget wallets and custody

- **Options:** (A) Pilot org funds a small set of Hedera accounts (one per demo role: employee, intern, maybe a manager), holds those keys, and the agents sign payments from them. (B) One org treasury account with per-employee allowances enforced only in Bloxchain / app logic, with a single signer. (C) The team custodially holds “employee” keys it created — fine for a dry run, **not** qualifying revenue.
- **Trade-off:** A is the clearest “org-funded budget wallets” story and maps to per-employee caps. B may be simpler but can look like one wallet, which is weaker for the intern-versus-employee demo and for proving multiple counterparties. C must stay out of the qualifying-revenue column.
- **Default:** A for the demo roles (at least employee allowed, intern rejected). Use C only for a private path test, then exclude those txs from qualifying revenue. Document key custody honestly in the README.
- **Why it matters:** Most Profitable cares who paid. Bloxchain cares that an allowed action and a rejected action are enforced on-chain. Confused custody will fail both.

### 5.8 Pricing model

- **Options:** (A) Dynamic price: `price = base × F × D × R` (freshness, depth, rarity), with simple weights, visible in the 402 amount. (B) Flat per-call price. (C) A more complex model (subscriptions, volume tiers, SLA rebates).
- **Trade-off:** A is the stated differentiator versus flat x402 memory APIs and versus ConduitX’s complexity / row-count pricing. B is easier and weaker on originality. C is out of scope (variant C rebate was explicitly deferred).
- **Default:** A, with the weights from the teammate brief as a starting point (F: <1h 3×, <24h 2×, older 1×; D: short pointer 1×, full cited answer 2×; R: public FAQ 1×, scarce official slice 2×). He may change the numbers. This formula is a **proposed MVP choice, not a sponsor rule**.
- **Why it matters:** Originality and the 30-second demo. Inside-the-org calls can use the same formula or a simpler employee rate; if you simplify employees to a flat rate, still show dynamic pricing on published outside slices.

### 5.9 Chains

- **Options for Hedera:** testnet only; testnet plus a mainnet payment if it is easy. Mainnet is extra points for Most Profitable, not required. Testnet qualifies.
- **Options for ENS:** Sepolia (enough); Mainnet (bonus). Must actually resolve.
- **Options for Bloxchain:** Sepolia; Base Sepolia; any other officially supported EVM in the catalog. Not Hedera.
- **Trade-off:** Mainnet and ENS Mainnet look better and cost setup time, faucets, and real funds. Putting ENS and Bloxchain on the **same** testnet reduces wallet and faucet pain.
- **Default:** Hedera **testnet** for settlement, spend, HCS, and HashScan links. ENS and Bloxchain both on **Sepolia**. Attempt Hedera mainnet or ENS Mainnet only if testnet is already demoable and time remains. Blocky402 base URLs already verified: `https://api.testnet.blocky402.com` and `https://api.blocky402.com`.
- **Why it matters:** Official Bloxchain addresses exist only on catalog networks. ENS requires a resolving name on Sepolia or Mainnet. Two chains are already required; a third is usually a mistake this weekend.

### 5.10 Storage and retrieval

- **Options:** (A) A small official document store plus straightforward retrieval (keyword or simple embeddings) with explicit source citations — enough to return a slice and a receipt. (B) A heavier RAG or graph-memory stack (Mem0, Zep, and similar). (C) Store documents only on-chain or on IPFS as the primary store.
- **Trade-off:** A can be built this weekend and still support “official source” citations in the HCS receipt. B spends the weekend on memory infra that already exists off-chain and does not win these prizes by itself. C is slow, expensive, and not required; HCS is for receipts and optional ledger publication, not the corpus.
- **Default:** A. Do not take a dependency on Mem0, Zep, Letta, or similar unless he insists and it is already familiar. Context lives on your servers, as he described; the chain holds payments, receipts, books, names, and guardrails.
- **Why it matters:** Judges for these prizes are scoring payments, books, names, and guardrails. A fancy retriever that is not official, not paid, or not receipted is the wrong flex.

### 5.11 Stretch scope (Smartest DeFi)

- **Options:** (A) Hard gate: do not start the treasury swap until the core is demoable (outside or third-party payments, desk spend, HashScan ledger, live ENS, Bloxchain allow/reject). Target decision at **Sun Dec 6, 2026, 17:00 IST**. (B) Build a swap in parallel from the start. (C) Drop Smartest DeFi entirely.
- **Trade-off:** A preserves the $13,750 stack. B risks an unfinished core. C is honest if he does not want DeFi in the story.
- **Default:** A. Planned stretch: the desk, after earning, decides under a written policy (for example, if HBAR cash exceeds X times inference burn, swap Y% into the token it uses to pay inference) and executes one Hedera DeFi action (SaucerSwap is the prize-page seed; unverified with Hedera). Log the decision on HCS. Optional: a larger-than-limit treasury move rejected by Bloxchain. If the gate fails, do not mention a swap in the video or the prize selection unless it actually shipped.
- **Why it matters:** Smartest DeFi is judged on how smart and useful the decision is, not profit. A bolt-on swap at hour 28 will not win it and can cost the qualifying demo.

### 5.12 Finalist opt-in and other leftovers

- **Finalist:** Optional. Live 7-minute judging if you advance. Payouts depend on team size. AWS credits of $10,000 are in the finalist pack; whether that is per team or per finalist is **unverified**. Default: **opt in**, as long as the Classic-track repo is clean. It does not replace partner-prize work.
- **ENS name:** Still open. `gravity.context402.eth` is only an example. Register a name he can actually get on the chosen ENS network, early, not at video time.
- **Language and hosting:** Not locked. Prefer whatever the team can ship fastest that can use the official JS/TS x402, Hedera, ENS, and Bloxchain libraries already cited. Do not spend the interview on framework shopping unless he wants to.
- **UCP / directory / HCS-14 / ERC-8004:** Extra points for Most Profitable, not required. Default: add HCS-14 or a directory listing only if it is cheap after the core is working.

---

## 6. Prize requirement checklists the plan must satisfy

Copy these into the plan and say, for each line, how the plan meets it. Pools are place splits, not a guaranteed payout.

### Hedera — Most Profitable Agent — $7,000 (1st $4,000 / 2nd $2,000 / 3rd $1,000)

Ask: an agent on Hedera that pays its own way. Earns from real counterparties, pays for its own inference, data, or compute, keeps running without top-ups. “Healthiest books wins.”

- Agent has its own Hedera account that both earns and spends.
- At least one payment received for work.
- At least one payment paid for its own input (real, not mocked).
- Revenue and cost ledger for the demo period, with transactions on **HashScan**.
- Revenue from counterparties other than the builder; own wallets do not count.
- Public GitHub repo with README covering setup, architecture, and **economic model**.
- Demo shows earn and spend. Hedera allows ≤5 minutes; ETHGlobal’s rule is 2–4 minutes — stay inside 2–4.

Extra points (not required): mainnet with real revenue; earning from other teams’ agents during the hackathon; ledger published on HCS; discoverable via UCP or a directory; on-chain identity via ERC-8004 or HCS-14.

### ENS — Best Integration of AI Agents with ENSv2 — $5,000 (1st $2,000 / 2nd $1,500 / 3rd $1,000 / 4th $500)

Ask: a functional project where ENSv2 gives agents a name others can find, verify, and pay.

- It is obvious how ENS improves identity and discoverability (not cosmetic).
- Agent names are registered on **Sepolia or Mainnet** and actually **resolve** (Mainnet is a bonus).
- Demo is functional, with **no hard-coded values**.
- A link to a **working live demo**; a video alone does not qualify.

Plan should use ENSIP-26 text records (`agent-context`, `agent-endpoint[mcp|a2a|web]`). ENSIP-28 and ENSIP-31 are available if useful; details of those two docs were not fully verified in the prize map beyond the links.

### ParticleCS — Best Governed Agentic App with Bloxchain Protocol — $1,750 (1st $1,000 / 2nd $500 / 3rd $250)

Ask: an agentic app where agents, automated systems, or humans share authority under on-chain guardrails.

- Use the latest public `@bloxchain/contracts` and `@bloxchain/sdk` with **current official deployment addresses**. npm was verified at `@bloxchain/sdk` v2.0.2 (updated 2026-12-02), peer `viem` ^2.49.4, optional peer `@bloxchain/contracts` ^2.0.0, Node ≥18.
- Deploy on an **officially supported network** with at least one governed Account. Use Sepolia or Base Sepolia, not Hedera.
- Public repo with setup, architecture, and explorer / transaction links.
- Demo (2–4 min) shows **both an allowed and a rejected action**, enforced on-chain.
- Root-level `FEEDBACK.md`, complete the Builder Feedback Form at https://forms.gle/DKkTisEkeEeh7nay7 with repo URL and `FEEDBACK.md` link, and **note form completion in the submission write-up**.

### Stretch only — Hedera Smartest DeFi Agent — $7,000 (1st $4,000 / 2nd $2,000 / 3rd $1,000)

Ask: an AI agent that decides and acts on DeFi on Hedera. Judged on how smart and useful, **not** profit.

- The agent decides on and executes at least one DeFi action (trade, order, deposit, repayment, or vote) on Hedera testnet or mainnet.
- Public repo with README covering setup, architecture, and **how it decides**.
- Demo shows a decision and an action (keep to 2–4 minutes overall).

Extra points: reacts to live data; guardrails; decision audit trail on HCS; multiple agents coordinating or competing; pays for its own data via x402; ERC-8004 or HCS-14 identity.

Do not select this prize on the submission form unless the action actually shipped.

### ETHGlobal submission rules the plan must also meet

- Deadline Sun Dec 6, 2026, 22:30 IST; submit earlier if possible.
- Classic track, fresh repo, real commit history.
- 2–4 min human-voiced video, ≥720p, no TTS, no speed-up, no phone recording.
- AI use documented in the repo.
- At most three partner prizes selected (Hedera’s tracks count as one).
- Every teammate accepted and staked (verify; still unverified).

---

## 7. Hard constraints and non-negotiables

These bind the interview, the plan, and the later build.

- **No code until Sachindra approves the written plan.**
- **Never fake payments, settlement, receipts, or HashScan links.** A mocked outbound “cost” or a payment from a builder wallet labeled as a customer fails Most Profitable. Teammate-wallet dry runs are allowed only if those transactions are excluded from the qualifying-revenue column and the README is honest.
- **Qualifying revenue is from non-builder wallets only.** Prefer a third-party pilot org. Reciprocal payments from other teams are fine.
- The desk agent must **really spend** from its Hedera account on inference, data, or compute at least once.
- **Fresh public repo, commit as you go.** No one giant end commit.
- **Human-voiced 2–4 minute demo**, ≥720p, no AI voiceover or TTS, no phone recording, no speed-up, no music-in-place-of-talking.
- **Document AI use** (this interview and any later coding assistance included). Prompts and specs go in the repo. Meaningful human contribution is required.
- **Bloxchain `FEEDBACK.md` and form** if that prize is selected; note the form in the write-up.
- **Bloxchain stays on an official catalog network** (Sepolia or Base Sepolia). Do not deploy it on Hedera.
- **Do not claim Smartest DeFi** without a decided and executed Hedera DeFi action.
- **Do not hard-code ENS** names, addresses, or endpoints in the demo path. The live demo URL must still work after submission.
- **Two-chain architecture is required** given the locked stack: Hedera for money and receipts, Sepolia or Base Sepolia for ENS and Bloxchain. State that clearly.
- If a choice in the interview would violate one of these, stop and say so.

---

## 8. Known risks

| Risk | Why it hurts | What you and Sachindra should do |
|---|---|---|
| Team not accepted or not staked | May be ineligible; applications already closed | First interview question. Check the Hacker Dashboard before planning a build. |
| No non-builder revenue | Fails Most Profitable regardless of demo quality | Lock a pilot org or outside payers early; start Discord outreach during the interview; keep published slices as backup |
| Inside-the-org demo uses builder wallets and is treated as qualifying revenue | Prize fail, and an honest judge will notice | Third-party funded wallets, or label the employee flow as non-qualifying and get outside payers |
| Demo looks like ConduitX (generic paid data + HCS receipt) | Judges saw that at ETHOnline 2026 | Lead with official org context, access rules, and freshness or official-source provenance |
| Bloxchain on Hedera | Official catalog has no Hedera row; official addresses required | Sepolia or Base Sepolia only |
| Stretch DeFi starts too early | Unfinished core qualifies for nothing | Sunday 17:00 IST gate, default on |
| ENS not resolving, or hard-coded URLs | Fails ENS; video alone is not enough | Register names early; click a live resolve in the video; ship a public URL |
| MCP-only path with no real HTTP 402 | Weak or broken x402 / Blocky402 integration | HTTP payment path first, MCP on top |
| Ingesting “all of an org’s context” | Deadline blowup | Seed official slices; light upload only if cheap |
| TTS, phone video, or a single giant commit | Submission or eligibility fail | Human voice, 720p or higher, commit as you go |
| Time (~26 hours from writing to deadline) | Two chains, real counterparties, video | Prefer defaults; cut the stretch; do not cut books, payers, ENS, or the Bloxchain reject |

Closest prior art to keep in mind, not to copy: [ConduitX](https://ethglobal.com/showcase/conduitx-nwmd9) (Hedera + Blocky402 + dynamic complexity pricing + HCS receipts on The Graph data) and [Knowledge01](https://ethglobal.com/showcase/knowledge01-usujd) (ENS-owned paid knowledge, x402 on Base, not Hedera). Flat-price x402 memory APIs already exist on Base (AgisHub, MemoryServe, Agent402). The wedge is official org context, employee access rules, and Hedera books.

---

## 9. Verified links and docs

Use these. Do not invent others as “official” if they are not here.

**Local sources**

- `/workspace/agentic-markets/prize-map.md` — official prize requirements as fetched.
- `/workspace/agentic-markets/context402.md` — market research and variants.
- `/workspace/agentic-markets/context402-brief.md` — human teammate brief (includes a proposed hour-by-hour plan and demo script you may adapt in the plan, not copy blindly).

**Hedera and x402**

- https://docs.hedera.com/
- https://blocky402.com/
- https://docs.hedera.com/solutions/ai/x402/facilitators
- https://github.com/hashgraph/hedera-agent-kit-js
- https://github.com/hedera-dev/hedera-skills
- https://docs.hedera.com/solutions/tools/scaffold-hbar
- https://hedera.com/discord
- HCS-14 (extra-point identity): https://hol.org/docs/standards/hcs-14/
- HCS-10 background (not required for the MVP): https://hol.org/standards/openconvai

**ENS**

- https://docs.ens.domains/ensip/26
- https://docs.ens.domains/ensip/28
- https://docs.ens.domains/ensip/31
- https://docs.ens.domains/ensv2/overview
- https://github.com/ensdomains/ens-cli
- https://docs.ens.domains/building-with-ai/

**Bloxchain**

- Supported networks (Hedera is not listed): https://docs.bloxchain.app/introduction/supported-networks
- https://www.npmjs.com/package/@bloxchain/sdk
- Feedback form: https://forms.gle/DKkTisEkeEeh7nay7

**Prior art (for positioning, not to clone)**

- https://ethglobal.com/showcase/conduitx-nwmd9
- https://ethglobal.com/showcase/knowledge01-usujd

**Still unverified (do not treat as fact)**

- Whether the Gravity team is accepted and staked.
- Final team size.
- Whether another Agentic Markets team is building the same wedge.
- Whether a custom Bloxchain deploy on Hedera would be accepted (do not risk it).
- Whether a SaucerSwap trade is accepted for Smartest DeFi.
- Whether Blocky402 mainnet revenue is realistic before the deadline (testnet qualifies).
- Official main-page event dates and build-start time (deadline itself is official).
- Whether the $10,000 AWS credits are per team or per finalist.
- Completeness of the earlier showcase sweep; Agentic.Market volume figures; AgentRAG pricing; the `$CONTEXT` Solana project.

---

## 10. Format of the final plan you must produce

After the interview and after Sachindra confirms the read-back, write a single markdown plan (for example `context402-plan.md` in the repo or workspace). It is the document he approves before any code. It should contain:

1. **Title, date, and deadline** in IST, plus team members and roles.
2. **Confirmed decisions** — every locked item from section 4, plus every open item from section 5 with his choice (not the menu of options).
3. **Product story for the demo**, in one short paragraph, including who the pilot org is, who pays, and the allowed/rejected Bloxchain beat.
4. **Prize selection** and a filled checklist from section 6: each requirement, how this plan meets it, and any extra points you will or will not chase.
5. **Architecture in words and a simple diagram** (components and chains only). Now you may specify the interfaces the team agreed: endpoints, MCP tools, data objects, pricing numbers, env vars, and package choices — because those are plan decisions, not pre-decided in this brief.
6. **Repo and work split**, including who owns recruitment of payers, video, README, AI-use doc, and the Bloxchain form.
7. **Milestone plan with IST timestamps** down to submit-by 22:00 IST on Sun Dec 6, 2026, with the stretch gate at 17:00 IST that day. Each milestone should have a visible acceptance check (for example: “a non-builder wallet pays, a slice and HCS receipt are returned, HashScan shows the inbound tx and a real outbound cost”).
8. **Demo video outline** (beats and timing), consistent with the 2–4 minute rules.
9. **Risks and fallbacks** (especially: no pilot org, ENS or Bloxchain delays, cut the stretch).
10. **Open items that remain unverified**, if any, and who will resolve them first.

End the plan with a single line for Sachindra to approve, for example: “Reply ‘approved’ to start building this plan, or tell me what to change.”

Do not start the repo until he approves.
