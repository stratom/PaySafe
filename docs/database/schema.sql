-- PaySafe: structural reference, verified 2026-12-05.
-- Includes migration 20261205000100_pey_engine (payment_instruments,
-- payment_webhook_events, payment_orphan_events, payment_numref_seq),
-- applied in Supabase with npm run db:migrate on 2026-12-05.
-- Includes migration 20261208000100_guardian_qr (payment_instruments.qr_hash,
-- verify_code and their indexes), applied in Supabase on 2026-12-08.
-- Includes migration 20261209000100_chat_orders (chat_conversations, chat_orders,
-- chat_messages), applied in Supabase on 2026-12-09.
-- No business rows, credentials, password values, grants or login roles.
-- Documentation snapshot; apply versioned migrations for deployment.
-- If executing for inspection, use an EMPTY isolated database.

BEGIN;
CREATE SCHEMA paysafe;
SET LOCAL search_path TO paysafe, pg_catalog;

CREATE TABLE paysafe."access_invitations" (
  "token_hash" text NOT NULL,
  "merchant_id" text NOT NULL,
  "email" text NOT NULL,
  "role" text NOT NULL,
  "expires_at" bigint NOT NULL,
  "accepted_at" bigint,
  "record_order" bigint GENERATED ALWAYS AS IDENTITY NOT NULL
);

CREATE TABLE paysafe."access_memberships" (
  "user_id" text NOT NULL,
  "merchant_id" text NOT NULL,
  "role" text NOT NULL,
  "record_order" bigint GENERATED ALWAYS AS IDENTITY NOT NULL
);

CREATE TABLE paysafe."access_sessions" (
  "token_hash" text NOT NULL,
  "user_id" text NOT NULL,
  "expires_at" bigint NOT NULL,
  "record_order" bigint GENERATED ALWAYS AS IDENTITY NOT NULL
);

CREATE TABLE paysafe."access_users" (
  "id" text NOT NULL,
  "name" text NOT NULL,
  "email" text NOT NULL,
  "salt" text NOT NULL,
  "password_hash" text NOT NULL,
  "record_order" bigint GENERATED ALWAYS AS IDENTITY NOT NULL
);

CREATE TABLE paysafe."calendar_appointments" (
  "id" text NOT NULL,
  "merchant_id" text NOT NULL,
  "buyer_id" text,
  "resource_id" text NOT NULL,
  "start_at" text NOT NULL,
  "end_at" text NOT NULL,
  "status" text NOT NULL,
  "version" integer NOT NULL,
  "data" jsonb NOT NULL,
  "record_order" bigint GENERATED ALWAYS AS IDENTITY NOT NULL
);

CREATE TABLE paysafe."calendar_history" (
  "appointment_id" text NOT NULL,
  "version" integer NOT NULL,
  "changed_at" text NOT NULL,
  "data" jsonb NOT NULL,
  "record_order" bigint GENERATED ALWAYS AS IDENTITY NOT NULL
);

CREATE TABLE paysafe."calendar_resources" (
  "id" text NOT NULL,
  "merchant_id" text NOT NULL,
  "data" jsonb NOT NULL,
  "record_order" bigint GENERATED ALWAYS AS IDENTITY NOT NULL
);

CREATE TABLE paysafe."chat_conversations" (
  "id" text NOT NULL,
  "merchant_id" text NOT NULL,
  "buyer_user_id" text NOT NULL,
  "buyer_name" text NOT NULL,
  "created_at" bigint NOT NULL,
  "last_message_at" bigint NOT NULL,
  "buyer_read_cursor" bigint DEFAULT 0 NOT NULL,
  "merchant_read_cursor" bigint DEFAULT 0 NOT NULL,
  "record_order" bigint GENERATED ALWAYS AS IDENTITY NOT NULL
);

CREATE TABLE paysafe."chat_messages" (
  "id" text NOT NULL,
  "conversation_id" text NOT NULL,
  "merchant_id" text NOT NULL,
  "sender" text NOT NULL,
  "sender_user_id" text,
  "kind" text NOT NULL,
  "body" text NOT NULL,
  "order_id" text,
  "created_at" bigint NOT NULL,
  "record_order" bigint GENERATED ALWAYS AS IDENTITY NOT NULL
);

CREATE TABLE paysafe."chat_orders" (
  "id" text NOT NULL,
  "merchant_id" text NOT NULL,
  "conversation_id" text NOT NULL,
  "buyer_user_id" text NOT NULL,
  "status" text NOT NULL,
  "description" text NOT NULL,
  "amount_cents" bigint,
  "charge_id" text,
  "created_at" bigint NOT NULL,
  "decided_at" bigint,
  "decided_by" text,
  "record_order" bigint GENERATED ALWAYS AS IDENTITY NOT NULL
);

CREATE TABLE paysafe."data_batches" (
  "batch_key" text NOT NULL,
  "owner_id" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "report" jsonb NOT NULL
);

CREATE TABLE paysafe."data_imports" (
  "source_hash" text NOT NULL,
  "imported_at" timestamp with time zone DEFAULT now() NOT NULL,
  "report" jsonb NOT NULL
);

CREATE TABLE paysafe."direct_loads" (
  "load_id" text NOT NULL,
  "loaded_at" timestamp with time zone DEFAULT now() NOT NULL,
  "report" jsonb NOT NULL
);

CREATE TABLE paysafe."guardian_audit" (
  "id" text NOT NULL,
  "merchant_id" text NOT NULL,
  "actor_id" text,
  "action" text NOT NULL,
  "rule_version" integer NOT NULL,
  "created_at" text NOT NULL,
  "details" text NOT NULL,
  "record_order" bigint GENERATED ALWAYS AS IDENTITY NOT NULL
);

CREATE TABLE paysafe."guardian_challenges" (
  "token_hash" text NOT NULL,
  "merchant_id" text NOT NULL,
  "actor_id" text NOT NULL,
  "fingerprint" text NOT NULL,
  "rule_version" integer NOT NULL,
  "expires_at" bigint NOT NULL,
  "consumed_at" bigint,
  "record_order" bigint GENERATED ALWAYS AS IDENTITY NOT NULL
);

CREATE TABLE paysafe."guardian_reviews" (
  "id" text NOT NULL,
  "merchant_id" text NOT NULL,
  "charge_id" text NOT NULL,
  "rule_version" integer NOT NULL,
  "actor_id" text NOT NULL,
  "reviewed_at" text NOT NULL,
  "note" text NOT NULL,
  "record_order" bigint GENERATED ALWAYS AS IDENTITY NOT NULL
);

CREATE TABLE paysafe."guardian_rules" (
  "merchant_id" text NOT NULL,
  "data" jsonb NOT NULL,
  "record_order" bigint GENERATED ALWAYS AS IDENTITY NOT NULL
);

CREATE TABLE paysafe."merchant_profiles" (
  "id" text NOT NULL,
  "slug" text NOT NULL,
  "settings" jsonb NOT NULL,
  "record_order" bigint GENERATED ALWAYS AS IDENTITY NOT NULL
);

CREATE TABLE paysafe."payment_charges" (
  "id" text NOT NULL,
  "merchant_id" text NOT NULL,
  "buyer_user_id" text,
  "public_token" text NOT NULL,
  "data" jsonb NOT NULL,
  "record_order" bigint GENERATED ALWAYS AS IDENTITY NOT NULL
);

CREATE TABLE paysafe."payment_instruments" (
  "id" text NOT NULL,
  "merchant_id" text NOT NULL,
  "charge_id" text NOT NULL,
  "provider" text DEFAULT 'pey'::text NOT NULL,
  "kind" text NOT NULL,
  "status" text NOT NULL,
  "num_ref" text NOT NULL,
  "requested_amount_cents" bigint NOT NULL,
  "charged_amount_cents" bigint NOT NULL,
  "is_test_amount" integer DEFAULT 0 NOT NULL,
  "pey_id" text,
  "pey_tx" text,
  "qr_string" text,
  "payment_url" text,
  "phone_last4" text,
  "created_at" bigint NOT NULL,
  "expires_at" bigint NOT NULL,
  "paid_at" bigint,
  "record_order" bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  "qr_hash" text,
  "verify_code" text
);

CREATE TABLE paysafe."payment_movements" (
  "id" text NOT NULL,
  "merchant_id" text NOT NULL,
  "charge_id" text NOT NULL,
  "data" jsonb NOT NULL,
  "record_order" bigint GENERATED ALWAYS AS IDENTITY NOT NULL
);

CREATE TABLE paysafe."payment_orphan_events" (
  "id" text NOT NULL,
  "provider" text DEFAULT 'pey'::text NOT NULL,
  "provider_tx_id" text,
  "event_type" text NOT NULL,
  "amount_cents" bigint NOT NULL,
  "concept" text,
  "received_at" bigint NOT NULL,
  "payload" jsonb NOT NULL,
  "resolved_charge_id" text,
  "record_order" bigint GENERATED ALWAYS AS IDENTITY NOT NULL
);

CREATE TABLE paysafe."payment_webhook_events" (
  "event_key" text NOT NULL,
  "provider" text DEFAULT 'pey'::text NOT NULL,
  "event_type" text NOT NULL,
  "provider_tx_id" text,
  "merchant_id" text,
  "charge_id" text,
  "instrument_id" text,
  "outcome" text NOT NULL,
  "payload" jsonb NOT NULL,
  "received_at" bigint NOT NULL,
  "record_order" bigint GENERATED ALWAYS AS IDENTITY NOT NULL
);

CREATE SEQUENCE paysafe."payment_numref_seq"
  INCREMENT BY 1 MINVALUE 1000 MAXVALUE 9999999 START WITH 1000 CYCLE;

CREATE TABLE paysafe."schema_migrations" (
  "version" text NOT NULL,
  "checksum" text NOT NULL,
  "applied_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE paysafe."whatsapp_shares" (
  "merchant_id" text NOT NULL,
  "charge_id" text NOT NULL,
  "shared_at" text NOT NULL,
  "record_order" bigint GENERATED ALWAYS AS IDENTITY NOT NULL
);

ALTER TABLE paysafe."access_invitations" ADD CONSTRAINT "access_invitations_pkey" PRIMARY KEY (token_hash);
ALTER TABLE paysafe."access_invitations" ADD CONSTRAINT "access_invitations_role_check" CHECK ((role = ANY (ARRAY['admin'::text, 'operator'::text])));
ALTER TABLE paysafe."access_memberships" ADD CONSTRAINT "access_memberships_pkey" PRIMARY KEY (user_id, merchant_id);
ALTER TABLE paysafe."access_memberships" ADD CONSTRAINT "access_memberships_role_check" CHECK ((role = ANY (ARRAY['owner'::text, 'admin'::text, 'operator'::text])));
ALTER TABLE paysafe."access_sessions" ADD CONSTRAINT "access_sessions_pkey" PRIMARY KEY (token_hash);
ALTER TABLE paysafe."access_users" ADD CONSTRAINT "access_users_email_key" UNIQUE (email);
ALTER TABLE paysafe."access_users" ADD CONSTRAINT "access_users_pkey" PRIMARY KEY (id);
ALTER TABLE paysafe."calendar_appointments" ADD CONSTRAINT "calendar_appointments_pkey" PRIMARY KEY (id);
ALTER TABLE paysafe."calendar_history" ADD CONSTRAINT "calendar_history_pkey" PRIMARY KEY (appointment_id, version);
ALTER TABLE paysafe."calendar_resources" ADD CONSTRAINT "calendar_resources_pkey" PRIMARY KEY (id);
ALTER TABLE paysafe."data_batches" ADD CONSTRAINT "data_batches_pkey" PRIMARY KEY (batch_key);
ALTER TABLE paysafe."data_imports" ADD CONSTRAINT "data_imports_pkey" PRIMARY KEY (source_hash);
ALTER TABLE paysafe."direct_loads" ADD CONSTRAINT "direct_loads_pkey" PRIMARY KEY (load_id);
ALTER TABLE paysafe."guardian_audit" ADD CONSTRAINT "guardian_audit_pkey" PRIMARY KEY (id);
ALTER TABLE paysafe."guardian_challenges" ADD CONSTRAINT "guardian_challenges_pkey" PRIMARY KEY (token_hash);
ALTER TABLE paysafe."guardian_reviews" ADD CONSTRAINT "guardian_reviews_pkey" PRIMARY KEY (id);
ALTER TABLE paysafe."guardian_rules" ADD CONSTRAINT "guardian_rules_pkey" PRIMARY KEY (merchant_id);
ALTER TABLE paysafe."merchant_profiles" ADD CONSTRAINT "merchant_profiles_pkey" PRIMARY KEY (id);
ALTER TABLE paysafe."merchant_profiles" ADD CONSTRAINT "merchant_profiles_slug_key" UNIQUE (slug);
ALTER TABLE paysafe."payment_charges" ADD CONSTRAINT "payment_charges_pkey" PRIMARY KEY (id);
ALTER TABLE paysafe."payment_charges" ADD CONSTRAINT "payment_charges_public_token_key" UNIQUE (public_token);
ALTER TABLE paysafe."payment_instruments" ADD CONSTRAINT "payment_instruments_pkey" PRIMARY KEY (id);
ALTER TABLE paysafe."payment_instruments" ADD CONSTRAINT "payment_instruments_charged_amount_cents_check" CHECK ((charged_amount_cents > 0));
ALTER TABLE paysafe."payment_instruments" ADD CONSTRAINT "payment_instruments_is_test_amount_check" CHECK ((is_test_amount = ANY (ARRAY[0, 1])));
ALTER TABLE paysafe."payment_instruments" ADD CONSTRAINT "payment_instruments_kind_check" CHECK ((kind = ANY (ARRAY['qr'::text, 'push'::text, 'link'::text])));
ALTER TABLE paysafe."payment_instruments" ADD CONSTRAINT "payment_instruments_requested_amount_cents_check" CHECK ((requested_amount_cents > 0));
ALTER TABLE paysafe."payment_instruments" ADD CONSTRAINT "payment_instruments_status_check" CHECK ((status = ANY (ARRAY['pending'::text, 'paid'::text, 'superseded'::text, 'expired'::text, 'failed'::text])));
ALTER TABLE paysafe."chat_conversations" ADD CONSTRAINT "chat_conversations_pkey" PRIMARY KEY (id);
ALTER TABLE paysafe."chat_conversations" ADD CONSTRAINT "chat_conversations_merchant_id_buyer_user_id_key" UNIQUE (merchant_id, buyer_user_id);
ALTER TABLE paysafe."chat_messages" ADD CONSTRAINT "chat_messages_pkey" PRIMARY KEY (id);
ALTER TABLE paysafe."chat_messages" ADD CONSTRAINT "chat_messages_sender_check" CHECK ((sender = ANY (ARRAY['buyer'::text, 'merchant'::text, 'system'::text])));
ALTER TABLE paysafe."chat_messages" ADD CONSTRAINT "chat_messages_kind_check" CHECK ((kind = ANY (ARRAY['text'::text, 'order'::text, 'charge'::text, 'paid'::text, 'rejected'::text, 'cancelled'::text])));
ALTER TABLE paysafe."chat_orders" ADD CONSTRAINT "chat_orders_pkey" PRIMARY KEY (id);
ALTER TABLE paysafe."chat_orders" ADD CONSTRAINT "chat_orders_status_check" CHECK ((status = ANY (ARRAY['requested'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text])));
ALTER TABLE paysafe."payment_movements" ADD CONSTRAINT "payment_movements_pkey" PRIMARY KEY (id);
ALTER TABLE paysafe."payment_orphan_events" ADD CONSTRAINT "payment_orphan_events_pkey" PRIMARY KEY (id);
ALTER TABLE paysafe."payment_orphan_events" ADD CONSTRAINT "payment_orphan_events_provider_tx_id_key" UNIQUE (provider_tx_id);
ALTER TABLE paysafe."payment_webhook_events" ADD CONSTRAINT "payment_webhook_events_pkey" PRIMARY KEY (event_key);
ALTER TABLE paysafe."payment_webhook_events" ADD CONSTRAINT "payment_webhook_events_outcome_check" CHECK ((outcome = ANY (ARRAY['paid'::text, 'ignored'::text, 'duplicate'::text, 'already_paid'::text, 'orphan'::text, 'rejected'::text])));
ALTER TABLE paysafe."schema_migrations" ADD CONSTRAINT "schema_migrations_pkey" PRIMARY KEY (version);
ALTER TABLE paysafe."whatsapp_shares" ADD CONSTRAINT "whatsapp_shares_pkey" PRIMARY KEY (merchant_id, charge_id);
ALTER TABLE paysafe."access_memberships" ADD CONSTRAINT "access_memberships_user_id_fkey" FOREIGN KEY (user_id) REFERENCES access_users(id);
ALTER TABLE paysafe."access_sessions" ADD CONSTRAINT "access_sessions_user_id_fkey" FOREIGN KEY (user_id) REFERENCES access_users(id);
ALTER TABLE paysafe."calendar_appointments" ADD CONSTRAINT "calendar_appointments_resource_id_fkey" FOREIGN KEY (resource_id) REFERENCES calendar_resources(id);
ALTER TABLE paysafe."data_batches" ADD CONSTRAINT "data_batches_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES access_users(id);
ALTER TABLE paysafe."payment_movements" ADD CONSTRAINT "payment_movements_charge_id_fkey" FOREIGN KEY (charge_id) REFERENCES payment_charges(id);
ALTER TABLE paysafe."payment_instruments" ADD CONSTRAINT "payment_instruments_charge_id_fkey" FOREIGN KEY (charge_id) REFERENCES payment_charges(id);
ALTER TABLE paysafe."payment_orphan_events" ADD CONSTRAINT "payment_orphan_events_resolved_charge_id_fkey" FOREIGN KEY (resolved_charge_id) REFERENCES payment_charges(id);
ALTER TABLE paysafe."chat_messages" ADD CONSTRAINT "chat_messages_conversation_id_fkey" FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id);
ALTER TABLE paysafe."chat_orders" ADD CONSTRAINT "chat_orders_conversation_id_fkey" FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id);

CREATE INDEX memberships_by_merchant ON paysafe.access_memberships USING btree (merchant_id);
CREATE INDEX calendar_by_resource ON paysafe.calendar_appointments USING btree (merchant_id, resource_id, start_at, end_at);
CREATE INDEX calendar_by_buyer ON paysafe.calendar_appointments USING btree (buyer_id);
CREATE INDEX calendar_resources_merchant ON paysafe.calendar_resources USING btree (merchant_id);
CREATE INDEX guardian_audit_merchant ON paysafe.guardian_audit USING btree (merchant_id, created_at);
CREATE INDEX charges_by_merchant ON paysafe.payment_charges USING btree (merchant_id);
CREATE INDEX charges_by_buyer ON paysafe.payment_charges USING btree (buyer_user_id);
CREATE INDEX movements_by_merchant ON paysafe.payment_movements USING btree (merchant_id);
CREATE INDEX instruments_by_charge ON paysafe.payment_instruments USING btree (merchant_id, charge_id, status);
CREATE UNIQUE INDEX instruments_by_pey_id ON paysafe.payment_instruments USING btree (provider, pey_id) WHERE (pey_id IS NOT NULL);
CREATE UNIQUE INDEX instruments_by_pey_tx ON paysafe.payment_instruments USING btree (provider, pey_tx) WHERE (pey_tx IS NOT NULL);
CREATE UNIQUE INDEX instruments_by_qr_hash ON paysafe.payment_instruments USING btree (qr_hash) WHERE (qr_hash IS NOT NULL);
CREATE INDEX instruments_by_verify_code ON paysafe.payment_instruments USING btree (verify_code) WHERE (verify_code IS NOT NULL);
CREATE UNIQUE INDEX webhook_events_by_provider_tx ON paysafe.payment_webhook_events USING btree (provider, provider_tx_id) WHERE ((provider_tx_id IS NOT NULL) AND (outcome = 'paid'::text));
CREATE INDEX chat_conversations_by_buyer ON paysafe.chat_conversations USING btree (buyer_user_id, last_message_at);
CREATE INDEX chat_conversations_by_merchant ON paysafe.chat_conversations USING btree (merchant_id, last_message_at);
CREATE INDEX chat_messages_by_conversation ON paysafe.chat_messages USING btree (conversation_id, record_order);
CREATE UNIQUE INDEX chat_orders_by_charge ON paysafe.chat_orders USING btree (charge_id) WHERE (charge_id IS NOT NULL);

COMMIT;
