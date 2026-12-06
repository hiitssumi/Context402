# Lessons

- Issue refs in prompts/docs (#n) are GitHub issue numbers; ticket titles are numbered one lower ("01" = #2).
- Neon `-pooler` hosts are transaction-mode: never use session advisory locks / session state there; use `pg_advisory_xact_lock` in one tx.
- When "simplifying" concurrent code, keep output order deterministic (index results, don't push from async callbacks).
- EVM sig auth: take the claimed address in a header and `verifyMessage`; pure recovery turns tampering into a 403 "stranger" instead of 401.
- Gateway must map Go-service 400s to 400 (else validation drift = 500s).
- Read provider terms before wiring a subscription API into a product backend: OpenCode Go chat models are coding-agent-only; embeddings are allowed from any client.
