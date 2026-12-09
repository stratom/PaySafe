SET LOCAL search_path TO paysafe, pg_catalog;
-- Pedidos por chat (src/features/orders/SPEC.md): conversaciones comprador ↔ comercio, pedidos y mensajes.
-- merchant_id y buyer_user_id son referencias lógicas, como en el resto del esquema (sin ON DELETE CASCADE).
CREATE TABLE IF NOT EXISTS chat_conversations (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL,
  buyer_user_id TEXT NOT NULL,
  buyer_name TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  last_message_at BIGINT NOT NULL,
  buyer_read_cursor BIGINT NOT NULL DEFAULT 0,
  merchant_read_cursor BIGINT NOT NULL DEFAULT 0,
  record_order BIGINT GENERATED ALWAYS AS IDENTITY,
  UNIQUE (merchant_id, buyer_user_id)
);
CREATE TABLE IF NOT EXISTS chat_orders (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL REFERENCES chat_conversations(id),
  buyer_user_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('requested', 'approved', 'rejected', 'cancelled')),
  description TEXT NOT NULL,
  amount_cents BIGINT,
  charge_id TEXT,
  created_at BIGINT NOT NULL,
  decided_at BIGINT,
  decided_by TEXT,
  record_order BIGINT GENERATED ALWAYS AS IDENTITY
);
CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES chat_conversations(id),
  merchant_id TEXT NOT NULL,
  sender TEXT NOT NULL CHECK (sender IN ('buyer', 'merchant', 'system')),
  sender_user_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('text', 'order', 'charge', 'paid', 'rejected', 'cancelled')),
  body TEXT NOT NULL,
  order_id TEXT,
  created_at BIGINT NOT NULL,
  record_order BIGINT GENERATED ALWAYS AS IDENTITY
);
CREATE INDEX IF NOT EXISTS chat_conversations_by_buyer ON chat_conversations(buyer_user_id, last_message_at);
CREATE INDEX IF NOT EXISTS chat_conversations_by_merchant ON chat_conversations(merchant_id, last_message_at);
CREATE INDEX IF NOT EXISTS chat_messages_by_conversation ON chat_messages(conversation_id, record_order);
CREATE UNIQUE INDEX IF NOT EXISTS chat_orders_by_charge ON chat_orders(charge_id) WHERE charge_id IS NOT NULL;
GRANT SELECT, INSERT, UPDATE, DELETE ON chat_conversations, chat_orders, chat_messages TO paysafe_api;
