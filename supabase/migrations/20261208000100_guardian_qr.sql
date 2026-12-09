SET LOCAL search_path TO paysafe, pg_catalog;

-- Guardián · huella y código corto de los QR CoDi emitidos (docs/guardian.md §4.1).
ALTER TABLE payment_instruments ADD COLUMN IF NOT EXISTS qr_hash TEXT;
ALTER TABLE payment_instruments ADD COLUMN IF NOT EXISTS verify_code TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS instruments_by_qr_hash
  ON payment_instruments(qr_hash) WHERE qr_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS instruments_by_verify_code
  ON payment_instruments(verify_code) WHERE verify_code IS NOT NULL;
