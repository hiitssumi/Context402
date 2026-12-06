-- Context402 initial schema. Amounts are tinybars (1 ℏ = 100,000,000).
-- chunks.embedding has no fixed dimension until the embeddings provider is chosen (Q33).
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE owners (
  ens            text PRIMARY KEY,
  payout_account text,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE slices (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner             text NOT NULL REFERENCES owners(ens),
  title             text NOT NULL,
  tags              text[] NOT NULL DEFAULT '{}',
  visibility        text NOT NULL CHECK (visibility IN ('private', 'published')),
  source            text NOT NULL,
  source_updated_at timestamptz,
  demo              boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX slices_owner_idx ON slices (owner);

CREATE TABLE chunks (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slice_id  uuid NOT NULL REFERENCES slices(id) ON DELETE CASCADE,
  ord       int NOT NULL,
  heading   text,
  text      text NOT NULL,
  embedding vector
);
CREATE INDEX chunks_slice_idx ON chunks (slice_id);

CREATE TABLE quotes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account      text NOT NULL,
  owner        text NOT NULL REFERENCES owners(ens),
  kind         text NOT NULL CHECK (kind IN ('query', 'chunks', 'inference')),
  request      jsonb NOT NULL,
  cap_tinybars bigint NOT NULL CHECK (cap_tinybars > 0),
  expires_at   timestamptz NOT NULL,
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'expired')),
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE receipts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id         uuid NOT NULL UNIQUE REFERENCES quotes(id),
  steps            jsonb NOT NULL DEFAULT '[]',
  charged_tinybars bigint NOT NULL,
  refund_tinybars  bigint NOT NULL DEFAULT 0,
  refund_tx        text,
  payout_tinybars  bigint NOT NULL DEFAULT 0,
  payout_tx        text,
  settlement_tx    text NOT NULL,
  hcs_seq          bigint,
  partial          boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- owner is not a foreign key: callers can be rejected for owners with no stored Slices.
CREATE TABLE rejections (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account    text NOT NULL,
  owner      text NOT NULL,
  slice_ids  uuid[] NOT NULL DEFAULT '{}',
  reason     text NOT NULL,
  hcs_seq    bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);
