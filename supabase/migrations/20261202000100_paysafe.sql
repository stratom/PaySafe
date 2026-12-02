CREATE SCHEMA IF NOT EXISTS paysafe;
SET LOCAL search_path TO paysafe, pg_catalog;
REVOKE ALL ON SCHEMA paysafe FROM PUBLIC;

-- identity-access
CREATE TABLE IF NOT EXISTS access_users (id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT NOT NULL UNIQUE,salt TEXT NOT NULL,password_hash TEXT NOT NULL,record_order BIGINT GENERATED ALWAYS AS IDENTITY);
    CREATE TABLE IF NOT EXISTS access_sessions (token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES access_users(id),expires_at BIGINT NOT NULL,record_order BIGINT GENERATED ALWAYS AS IDENTITY);
    CREATE TABLE IF NOT EXISTS access_memberships (user_id TEXT NOT NULL REFERENCES access_users(id),merchant_id TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('owner','admin','operator')),PRIMARY KEY(user_id,merchant_id),record_order BIGINT GENERATED ALWAYS AS IDENTITY);
    CREATE INDEX IF NOT EXISTS memberships_by_merchant ON access_memberships(merchant_id);
    CREATE TABLE IF NOT EXISTS access_invitations (token_hash TEXT PRIMARY KEY,merchant_id TEXT NOT NULL,email TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('admin','operator')),expires_at BIGINT NOT NULL,accepted_at BIGINT,record_order BIGINT GENERATED ALWAYS AS IDENTITY);

-- merchant
CREATE TABLE IF NOT EXISTS merchant_profiles (id TEXT PRIMARY KEY,slug TEXT NOT NULL UNIQUE,settings JSONB NOT NULL,record_order BIGINT GENERATED ALWAYS AS IDENTITY);

-- payments
CREATE TABLE IF NOT EXISTS payment_charges (id TEXT PRIMARY KEY,merchant_id TEXT NOT NULL,buyer_user_id TEXT,public_token TEXT NOT NULL UNIQUE,data JSONB NOT NULL,record_order BIGINT GENERATED ALWAYS AS IDENTITY);
    CREATE INDEX IF NOT EXISTS charges_by_merchant ON payment_charges(merchant_id);
    CREATE INDEX IF NOT EXISTS charges_by_buyer ON payment_charges(buyer_user_id);
    CREATE TABLE IF NOT EXISTS payment_movements (id TEXT PRIMARY KEY,merchant_id TEXT NOT NULL,charge_id TEXT NOT NULL REFERENCES payment_charges(id),data JSONB NOT NULL,record_order BIGINT GENERATED ALWAYS AS IDENTITY);
    CREATE INDEX IF NOT EXISTS movements_by_merchant ON payment_movements(merchant_id);

-- whatsapp
CREATE TABLE IF NOT EXISTS whatsapp_shares (merchant_id TEXT NOT NULL,charge_id TEXT NOT NULL,shared_at TEXT NOT NULL,PRIMARY KEY(merchant_id,charge_id),record_order BIGINT GENERATED ALWAYS AS IDENTITY);

-- fraud-shield
CREATE TABLE IF NOT EXISTS guardian_rules (merchant_id TEXT PRIMARY KEY,data JSONB NOT NULL,record_order BIGINT GENERATED ALWAYS AS IDENTITY);
    CREATE TABLE IF NOT EXISTS guardian_audit (id TEXT PRIMARY KEY,merchant_id TEXT NOT NULL,actor_id TEXT,action TEXT NOT NULL,rule_version INTEGER NOT NULL,created_at TEXT NOT NULL,details TEXT NOT NULL,record_order BIGINT GENERATED ALWAYS AS IDENTITY);
    CREATE INDEX IF NOT EXISTS guardian_audit_merchant ON guardian_audit(merchant_id,created_at);
    CREATE TABLE IF NOT EXISTS guardian_reviews (id TEXT PRIMARY KEY,merchant_id TEXT NOT NULL,charge_id TEXT NOT NULL,rule_version INTEGER NOT NULL,actor_id TEXT NOT NULL,reviewed_at TEXT NOT NULL,note TEXT NOT NULL,record_order BIGINT GENERATED ALWAYS AS IDENTITY);
    CREATE TABLE IF NOT EXISTS guardian_challenges (token_hash TEXT PRIMARY KEY,merchant_id TEXT NOT NULL,actor_id TEXT NOT NULL,fingerprint TEXT NOT NULL,rule_version INTEGER NOT NULL,expires_at BIGINT NOT NULL,consumed_at BIGINT,record_order BIGINT GENERATED ALWAYS AS IDENTITY);

-- scheduling
CREATE TABLE IF NOT EXISTS calendar_resources (id TEXT PRIMARY KEY,merchant_id TEXT NOT NULL,data JSONB NOT NULL,record_order BIGINT GENERATED ALWAYS AS IDENTITY);
    CREATE INDEX IF NOT EXISTS calendar_resources_merchant ON calendar_resources(merchant_id);
    CREATE TABLE IF NOT EXISTS calendar_appointments (id TEXT PRIMARY KEY,merchant_id TEXT NOT NULL,buyer_id TEXT,resource_id TEXT NOT NULL REFERENCES calendar_resources(id),start_at TEXT NOT NULL,end_at TEXT NOT NULL,status TEXT NOT NULL,version INTEGER NOT NULL,data JSONB NOT NULL,record_order BIGINT GENERATED ALWAYS AS IDENTITY);
    CREATE INDEX IF NOT EXISTS calendar_by_resource ON calendar_appointments(merchant_id,resource_id,start_at,end_at);
    CREATE INDEX IF NOT EXISTS calendar_by_buyer ON calendar_appointments(buyer_id);
    CREATE TABLE IF NOT EXISTS calendar_history (appointment_id TEXT NOT NULL,version INTEGER NOT NULL,changed_at TEXT NOT NULL,data JSONB NOT NULL,PRIMARY KEY(appointment_id,version),record_order BIGINT GENERATED ALWAYS AS IDENTITY);

CREATE TABLE data_imports (source_hash TEXT PRIMARY KEY, imported_at TIMESTAMPTZ NOT NULL DEFAULT now(), report JSONB NOT NULL);
CREATE TABLE data_batches (batch_key TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES access_users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT now(), report JSONB NOT NULL);
DO $roles$ BEGIN
IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='paysafe_api') THEN
 CREATE ROLE paysafe_api NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
END IF;
END $roles$;
REVOKE ALL ON ALL TABLES IN SCHEMA paysafe FROM PUBLIC;
GRANT USAGE ON SCHEMA paysafe TO paysafe_api;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA paysafe TO paysafe_api;
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA paysafe TO paysafe_api;
REVOKE ALL ON data_imports,data_batches FROM paysafe_api;
ALTER DEFAULT PRIVILEGES IN SCHEMA paysafe GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO paysafe_api;
ALTER DEFAULT PRIVILEGES IN SCHEMA paysafe GRANT USAGE,SELECT ON SEQUENCES TO paysafe_api;
