import { randomUUID } from 'node:crypto';
import { fail } from '../../../platform/server/http.mjs';
import { moduleTransfer } from '../../../platform/server/transfer.mjs';
import { cleanMessage, cleanOrderText, MAX_OPEN_ORDERS } from '../contracts/index.ts';

// Pedidos por chat (src/features/orders/SPEC.md): conversaciones comprador ↔ comercio, mensajes y pedidos.
// El cobro y el pago pertenecen a payments; aquí solo se guarda el vínculo pedido → cobro.

const conversationView = (row) => row && ({
  id: row.id,
  merchantId: row.merchant_id,
  buyerUserId: row.buyer_user_id,
  buyerName: row.buyer_name,
  createdAt: new Date(Number(row.created_at)).toISOString(),
  lastMessageAt: new Date(Number(row.last_message_at)).toISOString(),
});
const messageView = (row) => ({
  id: row.id,
  cursor: Number(row.position),
  conversationId: row.conversation_id,
  sender: row.sender,
  kind: row.kind,
  body: row.body,
  orderId: row.order_id || null,
  createdAt: new Date(Number(row.created_at)).toISOString(),
});
const orderView = (row) => row && ({
  id: row.id,
  conversationId: row.conversation_id,
  status: row.status,
  description: row.description,
  amountCents: row.amount_cents === null || row.amount_cents === undefined ? null : Number(row.amount_cents),
  chargeId: row.charge_id || null,
  createdAt: new Date(Number(row.created_at)).toISOString(),
});

/** Bus en memoria para avisar en tiempo real (SSE) a quien participa en una conversación. */
export function createChatBus() {
  const subscribers = new Set();
  return {
    subscribe(subscriber) { subscribers.add(subscriber); return () => subscribers.delete(subscriber); },
    publish(event) {
      for (const subscriber of subscribers) {
        if (subscriber.userId === event.buyerUserId || subscriber.merchantIds.has(event.merchantId)) {
          try { subscriber.send(event); } catch { subscribers.delete(subscriber); }
        }
      }
    },
    size: () => subscribers.size,
  };
}

export async function ordersService(db, { bus = createChatBus() } = {}) {
  if (db.dialect === 'sqlite') {
    await db.exec(`CREATE TABLE IF NOT EXISTS chat_conversations (id TEXT PRIMARY KEY,merchant_id TEXT NOT NULL,buyer_user_id TEXT NOT NULL,buyer_name TEXT NOT NULL,created_at INTEGER NOT NULL,last_message_at INTEGER NOT NULL,buyer_read_cursor INTEGER NOT NULL DEFAULT 0,merchant_read_cursor INTEGER NOT NULL DEFAULT 0,UNIQUE(merchant_id,buyer_user_id));
    CREATE TABLE IF NOT EXISTS chat_orders (id TEXT PRIMARY KEY,merchant_id TEXT NOT NULL,conversation_id TEXT NOT NULL REFERENCES chat_conversations(id),buyer_user_id TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('requested','approved','rejected','cancelled')),description TEXT NOT NULL,amount_cents INTEGER,charge_id TEXT,created_at INTEGER NOT NULL,decided_at INTEGER,decided_by TEXT);
    CREATE TABLE IF NOT EXISTS chat_messages (id TEXT PRIMARY KEY,conversation_id TEXT NOT NULL REFERENCES chat_conversations(id),merchant_id TEXT NOT NULL,sender TEXT NOT NULL CHECK(sender IN ('buyer','merchant','system')),sender_user_id TEXT,kind TEXT NOT NULL CHECK(kind IN ('text','order','charge','paid','rejected','cancelled')),body TEXT NOT NULL,order_id TEXT,created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS chat_conversations_by_buyer ON chat_conversations(buyer_user_id,last_message_at);
    CREATE INDEX IF NOT EXISTS chat_conversations_by_merchant ON chat_conversations(merchant_id,last_message_at);
    CREATE INDEX IF NOT EXISTS chat_messages_by_conversation ON chat_messages(conversation_id);
    CREATE UNIQUE INDEX IF NOT EXISTS chat_orders_by_charge ON chat_orders(charge_id) WHERE charge_id IS NOT NULL;`);
  }

  async function conversation(id) {
    const row = await db.prepare('SELECT * FROM chat_conversations WHERE id=$1').get(id);
    if (!row) fail(404, 'Conversación no encontrada.');
    return row;
  }
  async function order(merchantId, id) {
    const row = await db.prepare('SELECT * FROM chat_orders WHERE id=$1 AND merchant_id=$2').get(id, merchantId);
    if (!row) fail(404, 'Pedido no encontrado.');
    return row;
  }
  async function post(conv, { sender, senderUserId = null, kind, body, orderId = null, now = Date.now() }) {
    const message = { id: randomUUID(), created_at: now };
    await db.prepare('INSERT INTO chat_messages (id,conversation_id,merchant_id,sender,sender_user_id,kind,body,order_id,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)')
      .run(message.id, conv.id, conv.merchant_id, sender, senderUserId, kind, body, orderId, now);
    await db.prepare('UPDATE chat_conversations SET last_message_at=$1 WHERE id=$2').run(now, conv.id);
    const row = await db.prepare('SELECT *, record_order AS position FROM chat_messages WHERE id=$1').get(message.id);
    // Quien escribe ya leyó su propio mensaje.
    if (sender === 'buyer') await db.prepare('UPDATE chat_conversations SET buyer_read_cursor=$1 WHERE id=$2').run(Number(row.position), conv.id);
    if (sender === 'merchant') await db.prepare('UPDATE chat_conversations SET merchant_read_cursor=$1 WHERE id=$2').run(Number(row.position), conv.id);
    bus.publish({ type: 'message', conversationId: conv.id, merchantId: conv.merchant_id, buyerUserId: conv.buyer_user_id });
    return messageView(row);
  }
  async function summaries(rows, side) {
    return await Promise.all(rows.map(async (row) => {
      const last = await db.prepare('SELECT *, record_order AS position FROM chat_messages WHERE conversation_id=$1 ORDER BY record_order DESC LIMIT 1').get(row.id);
      const readCursor = Number(side === 'buyer' ? row.buyer_read_cursor : row.merchant_read_cursor);
      const unread = await db.prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE conversation_id=$1 AND record_order>$2 AND sender<>$3").get(row.id, readCursor, side);
      const open = await db.prepare("SELECT COUNT(*) AS n FROM chat_orders WHERE conversation_id=$1 AND status='requested'").get(row.id);
      return { ...conversationView(row), lastMessage: last ? messageView(last) : null, unread: Number(unread?.n ?? 0), openOrders: Number(open?.n ?? 0) };
    }));
  }

  return {
    bus,
    conversation,
    async open(merchantId, buyer, now = Date.now()) {
      // Una conversación por comprador y comercio; la restricción única resuelve aperturas simultáneas.
      await db.prepare('INSERT INTO chat_conversations (id,merchant_id,buyer_user_id,buyer_name,created_at,last_message_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (merchant_id,buyer_user_id) DO NOTHING')
        .run(randomUUID(), merchantId, buyer.id, String(buyer.name || 'Cliente').slice(0, 80), now, now);
      return conversationView(await db.prepare('SELECT * FROM chat_conversations WHERE merchant_id=$1 AND buyer_user_id=$2').get(merchantId, buyer.id));
    },
    async forBuyer(userId) {
      return await summaries(await db.prepare('SELECT * FROM chat_conversations WHERE buyer_user_id=$1 ORDER BY last_message_at DESC').all(userId), 'buyer');
    },
    async forMerchant(merchantId) {
      return await summaries(await db.prepare('SELECT * FROM chat_conversations WHERE merchant_id=$1 ORDER BY last_message_at DESC').all(merchantId), 'merchant');
    },
    async thread(conversationId, after = 0) {
      const rows = after > 0
        ? await db.prepare('SELECT *, record_order AS position FROM chat_messages WHERE conversation_id=$1 AND record_order>$2 ORDER BY record_order').all(conversationId, after)
        : (await db.prepare('SELECT *, record_order AS position FROM chat_messages WHERE conversation_id=$1 ORDER BY record_order DESC LIMIT 200').all(conversationId)).reverse();
      const orders = await db.prepare('SELECT * FROM chat_orders WHERE conversation_id=$1').all(conversationId);
      return { messages: rows.map(messageView), orders: orders.map(orderView) };
    },
    async markRead(conversationId, side) {
      const last = await db.prepare('SELECT MAX(record_order) AS c FROM chat_messages WHERE conversation_id=$1').get(conversationId);
      const column = side === 'buyer' ? 'buyer_read_cursor' : 'merchant_read_cursor';
      await db.prepare(`UPDATE chat_conversations SET ${column}=$1 WHERE id=$2`).run(Number(last?.c ?? 0), conversationId);
    },
    async send(conversationId, side, userId, text) {
      const conv = await conversation(conversationId);
      const body = cleanMessage(text);
      if (!body) fail(400, 'Escribe un mensaje de hasta 1,000 caracteres.');
      return await post(conv, { sender: side, senderUserId: userId, kind: 'text', body });
    },
    async requestOrder(conversationId, userId, text) {
      const conv = await conversation(conversationId);
      if (conv.buyer_user_id !== userId) fail(403, 'Solo el cliente de esta conversación puede pedir.');
      const description = cleanOrderText(text);
      if (!description) fail(400, 'Describe tu pedido en hasta 500 caracteres.');
      await db.lock('chat:' + conv.merchant_id + ':' + conv.buyer_user_id);
      const open = await db.prepare("SELECT COUNT(*) AS n FROM chat_orders WHERE conversation_id=$1 AND status='requested'").get(conv.id);
      if (Number(open?.n ?? 0) >= MAX_OPEN_ORDERS) fail(409, `Tienes ${MAX_OPEN_ORDERS} pedidos esperando respuesta. Espera a que el comercio responda.`);
      const id = randomUUID(); const now = Date.now();
      await db.prepare("INSERT INTO chat_orders (id,merchant_id,conversation_id,buyer_user_id,status,description,created_at) VALUES ($1,$2,$3,$4,'requested',$5,$6)")
        .run(id, conv.merchant_id, conv.id, conv.buyer_user_id, description, now);
      await post(conv, { sender: 'buyer', senderUserId: userId, kind: 'order', body: description, orderId: id, now });
      return orderView(await order(conv.merchant_id, id));
    },
    /** Devuelve un pedido pendiente para aprobarlo; la composición crea el cobro y llama a `approved`, que solo gana una vez. */
    async pendingOrder(merchantId, orderId) {
      const row = await order(merchantId, orderId);
      if (row.status !== 'requested') fail(409, 'Este pedido ya fue atendido.');
      const conv = await conversation(row.conversation_id);
      return { order: orderView(row), conversation: conversationView(conv) };
    },
    async approved(merchantId, orderId, actorId, { amountCents, chargeId }) {
      const row = await order(merchantId, orderId);
      const result = await db.prepare("UPDATE chat_orders SET status='approved',amount_cents=$1,charge_id=$2,decided_at=$3,decided_by=$4 WHERE id=$5 AND merchant_id=$6 AND status='requested'")
        .run(amountCents, chargeId, Date.now(), actorId, orderId, merchantId);
      if (!result.changes) fail(409, 'Este pedido ya fue atendido.');
      await post(await conversation(row.conversation_id), { sender: 'merchant', senderUserId: actorId, kind: 'charge', body: chargeId, orderId });
      return orderView(await order(merchantId, orderId));
    },
    /** Cobro que el comercio envía por iniciativa propia: queda como pedido ya aprobado con su cobro. */
    async directCharge(conversationId, actorId, { description, amountCents, chargeId }) {
      const conv = await conversation(conversationId);
      const id = randomUUID(); const now = Date.now();
      await db.prepare("INSERT INTO chat_orders (id,merchant_id,conversation_id,buyer_user_id,status,description,amount_cents,charge_id,created_at,decided_at,decided_by) VALUES ($1,$2,$3,$4,'approved',$5,$6,$7,$8,$8,$9)")
        .run(id, conv.merchant_id, conv.id, conv.buyer_user_id, description, amountCents, chargeId, now, actorId);
      await post(conv, { sender: 'merchant', senderUserId: actorId, kind: 'charge', body: chargeId, orderId: id, now });
      return orderView(await order(conv.merchant_id, id));
    },
    async reject(merchantId, orderId, actorId, reason) {
      await db.lock('chat-order:' + orderId);
      const row = await order(merchantId, orderId);
      if (row.status !== 'requested') fail(409, 'Este pedido ya fue atendido.');
      const note = cleanMessage(reason || '') || 'El comercio no puede atender este pedido.';
      await db.prepare("UPDATE chat_orders SET status='rejected',decided_at=$1,decided_by=$2 WHERE id=$3").run(Date.now(), actorId, orderId);
      await post(await conversation(row.conversation_id), { sender: 'merchant', senderUserId: actorId, kind: 'rejected', body: note, orderId });
      return orderView(await order(merchantId, orderId));
    },
    async cancel(conversationId, userId, orderId) {
      const conv = await conversation(conversationId);
      if (conv.buyer_user_id !== userId) fail(403, 'Solo el cliente puede cancelar su pedido.');
      await db.lock('chat-order:' + orderId);
      const row = await order(conv.merchant_id, orderId);
      if (row.conversation_id !== conv.id) fail(404, 'Pedido no encontrado.');
      if (row.status !== 'requested') fail(409, 'Este pedido ya fue atendido; si ya tiene cobro, pide al comercio que lo cancele.');
      await db.prepare("UPDATE chat_orders SET status='cancelled',decided_at=$1,decided_by=$2 WHERE id=$3").run(Date.now(), userId, orderId);
      await post(conv, { sender: 'buyer', senderUserId: userId, kind: 'cancelled', body: 'Pedido cancelado por el cliente.', orderId });
      return orderView(await order(conv.merchant_id, orderId));
    },
    /** Llamado por la composición cuando payments confirma un pago: deja constancia en el chat del pedido. */
    async chargePaid({ merchantId, chargeId, amountCents }) {
      const row = await db.prepare('SELECT * FROM chat_orders WHERE merchant_id=$1 AND charge_id=$2').get(merchantId, chargeId);
      if (!row) return null;
      return await post(await conversation(row.conversation_id), { sender: 'system', kind: 'paid', body: String(amountCents), orderId: row.id });
    },
  };
}
export const transfer = moduleTransfer(['chat_conversations', 'chat_orders', 'chat_messages']);
