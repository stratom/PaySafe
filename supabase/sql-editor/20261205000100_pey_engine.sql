-- PaySafe · motor de pagos PEY para Supabase SQL Editor (rol postgres).
-- Equivale a aplicar supabase/migrations/20261205000100_pey_engine.sql con npm run db:migrate:
-- crea payment_instruments, payment_webhook_events, payment_orphan_events y payment_numref_seq,
-- y registra la migración en paysafe.schema_migrations con su checksum para que db:migrate no la repita.
-- Generado desde el archivo de migración; no editar a mano. Seguro de ejecutar más de una vez.

BEGIN;

DO $$
BEGIN
  IF to_regclass('paysafe.schema_migrations') IS NULL THEN
    RAISE EXCEPTION 'No existe paysafe.schema_migrations: aplica primero la base de PaySafe.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM paysafe.schema_migrations WHERE version = '20261202000100_paysafe.sql') THEN
    RAISE EXCEPTION 'Falta la migración base 20261202000100_paysafe.sql en paysafe.schema_migrations.';
  END IF;
  IF EXISTS (SELECT 1 FROM paysafe.schema_migrations
             WHERE version = '20261205000100_pey_engine.sql' AND checksum <> '49227f9ccfc0db14f293624e32cf64d7fdf07870a837773fa0595c7dd2945861') THEN
    RAISE EXCEPTION 'La migración 20261205000100_pey_engine.sql ya está registrada con otro checksum.';
  END IF;
END
$$;

-- ===== Contenido íntegro de 20261205000100_pey_engine.sql =====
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
-- ===== Fin de la migración =====

INSERT INTO paysafe.schema_migrations (version, checksum)
VALUES ('20261205000100_pey_engine.sql', '49227f9ccfc0db14f293624e32cf64d7fdf07870a837773fa0595c7dd2945861')
ON CONFLICT (version) DO NOTHING;

COMMIT;

-- Comprobación: debe devolver 3 tablas, la secuencia y la migración registrada.
SELECT 'tabla' AS tipo, table_name AS nombre FROM information_schema.tables
 WHERE table_schema = 'paysafe'
   AND table_name IN ('payment_instruments', 'payment_webhook_events', 'payment_orphan_events')
UNION ALL
SELECT 'secuencia', sequence_name FROM information_schema.sequences
 WHERE sequence_schema = 'paysafe' AND sequence_name = 'payment_numref_seq'
UNION ALL
SELECT 'migración', version FROM paysafe.schema_migrations
 WHERE version = '20261205000100_pey_engine.sql';
