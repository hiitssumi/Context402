-- Fix embedding size to 1536 (text-embedding-3-small, ADR-0006) and index for cosine search.
-- Fails if any existing row has a different size: re-embed before migrating such data.
ALTER TABLE chunks ALTER COLUMN embedding TYPE vector(1536);
ALTER TABLE chunks ALTER COLUMN embedding SET NOT NULL;
CREATE INDEX chunks_embedding_hnsw_idx ON chunks USING hnsw (embedding vector_cosine_ops);
