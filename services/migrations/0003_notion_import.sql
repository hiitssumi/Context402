-- Notion import (#15, ADR-0008): where a Slice's source lives, and each Owner's sealed Notion token.
-- The token is AES-256-GCM ciphertext made by the Gateway; this database never holds it in plaintext.
ALTER TABLE slices ADD COLUMN source_url text;
ALTER TABLE owners ADD COLUMN notion_token_ciphertext text;
