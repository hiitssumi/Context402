# Notion tokens are encrypted by the Gateway; the Chunk service stores only ciphertext

An Owner connects Notion by giving the Gateway an internal-integration token. The token is a credential for the Owner's whole workspace, so it is encrypted with AES-256-GCM by the Gateway before it leaves the process, under `SECRETS_KEY` (32 bytes, base64). The key exists only in the Gateway's environment. The ciphertext is stored on the Owner's row through the Chunk service's internal API, which keeps every database write behind that service (ADR-0005) without giving it, or a database dump, the ability to read the token. No public API ever returns the token or its ciphertext; Owners can only replace it.

We chose this over storing nothing (the Owner re-sends the token on every import) because the issue asks for the token to be stored, and Owners list and import pages over several requests (pick, then import, then import more later). We did not use a KMS: the testnet MVP has one deployment and no KMS account.

## Consequences

- Losing `SECRETS_KEY` makes every stored token unreadable; Owners must reconnect Notion. Rotating the key means re-encrypting or asking Owners to reconnect.
- The ciphertext format is `v1.<iv>.<tag>.<data>` (base64url parts), so a later key or algorithm can be added beside v1.
- Re-importing a page creates a new Slice; updating the earlier Slice in place is not supported yet.
- A Slice imported from Notion records the page URL as its `sourceUrl` and, unless the Owner sets one, the page's `last_edited_time` as its source date.
