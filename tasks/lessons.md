# Lessons

- Issue refs in prompts/docs (#n) are GitHub issue numbers; ticket titles are numbered one lower ("01" = #2).
- Neon `-pooler` hosts are transaction-mode: never use session advisory locks / session state there; use `pg_advisory_xact_lock` in one tx.
- When "simplifying" concurrent code, keep output order deterministic (index results, don't push from async callbacks).
