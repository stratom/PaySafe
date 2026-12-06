SET LOCAL search_path TO paysafe, pg_catalog;

CREATE TABLE IF NOT EXISTS payment_instruments (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL,
  charge_id TEXT NOT NULL REFERENCES payment_charges(id),
  provider TEXT NOT NULL DEFAULT 'pey',
  kind TEXT NOT NULL CHECK (kind IN ('qr', 'push', 'link')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'superseded', 'expired', 'failed')),
  num_ref TEXT NOT NULL,
  requested_amount_cents BIGINT NOT NULL CHECK (requested_amount_cents > 0),
  charged_amount_cents BIGINT NOT NULL CHECK (charged_amount_cents > 0),
  is_test_amount INTEGER NOT NULL DEFAULT 0 CHECK (is_test_amount IN (0, 1)),
  pey_id TEXT,
  pey_tx TEXT,
  qr_string TEXT,
  payment_url TEXT,
  phone_last4 TEXT,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  paid_at BIGINT,
  record_order BIGINT GENERATED ALWAYS AS IDENTITY
);

CREATE INDEX IF NOT EXISTS instruments_by_charge
  ON payment_instruments(merchant_id, charge_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS instruments_by_pey_id
  ON payment_instruments(provider, pey_id) WHERE pey_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS instruments_by_pey_tx
  ON payment_instruments(provider, pey_tx) WHERE pey_tx IS NOT NULL;

CREATE TABLE IF NOT EXISTS payment_webhook_events (
  event_key TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'pey',
  event_type TEXT NOT NULL,
  provider_tx_id TEXT,
  merchant_id TEXT,
  charge_id TEXT,
  instrument_id TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('paid', 'ignored', 'duplicate', 'already_paid', 'orphan', 'rejected')),
  payload JSONB NOT NULL,
  received_at BIGINT NOT NULL,
  record_order BIGINT GENERATED ALWAYS AS IDENTITY
);

CREATE UNIQUE INDEX IF NOT EXISTS webhook_events_by_provider_tx
  ON payment_webhook_events(provider, provider_tx_id)
  WHERE provider_tx_id IS NOT NULL AND outcome = 'paid';

CREATE TABLE IF NOT EXISTS payment_orphan_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'pey',
  provider_tx_id TEXT UNIQUE,
  event_type TEXT NOT NULL,
  amount_cents BIGINT NOT NULL,
  concept TEXT,
  received_at BIGINT NOT NULL,
  payload JSONB NOT NULL,
  resolved_charge_id TEXT REFERENCES payment_charges(id),
  record_order BIGINT GENERATED ALWAYS AS IDENTITY
);

CREATE SEQUENCE IF NOT EXISTS payment_numref_seq
  MINVALUE 1000 MAXVALUE 9999999 CYCLE;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  payment_instruments, payment_webhook_events, payment_orphan_events
  TO paysafe_api;
GRANT USAGE, SELECT ON SEQUENCE payment_numref_seq TO paysafe_api;
