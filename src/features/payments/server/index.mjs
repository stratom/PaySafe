import { randomBytes, randomUUID } from 'node:crypto';
import { createCharge, cancelCharge, chargeStatus, balanceAmount, paidAmount } from '../contracts/index.ts';
import { transaction } from '../../../platform/server/database.mjs';
import { fail } from '../../../platform/server/http.mjs';
import { moduleTransfer } from '../../../platform/server/transfer.mjs';
import { createPeyClient } from './pey-client.mjs';
import { verifyStandardWebhook } from './webhook-signature.mjs';
import {
  issueInstrument as createProviderInstrument,
  parseTestAmountCents,
  resolveTestCreditMode,
  toPublicInstrument,
  validateTestAmountPolicy,
} from './instruments.mjs';
import { processNormalizedEvent, reconcilePending } from './reconciliation.mjs';
import { backfillQrVerification, lookupQrInstrument } from './qr-verification.mjs';

// La nota del cobro es interna del comercio: las vistas del comprador nunca la incluyen.
function buyerView({ note: _note, ...charge }) { return charge; }

export async function paymentsService(db, config = {}) {
  if (db.dialect === 'sqlite') {
    await db.exec(`CREATE TABLE IF NOT EXISTS payment_charges (id TEXT PRIMARY KEY,merchant_id TEXT NOT NULL,buyer_user_id TEXT,public_token TEXT NOT NULL UNIQUE,data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS charges_by_merchant ON payment_charges(merchant_id);
    CREATE INDEX IF NOT EXISTS charges_by_buyer ON payment_charges(buyer_user_id);
    CREATE TABLE IF NOT EXISTS payment_movements (id TEXT PRIMARY KEY,merchant_id TEXT NOT NULL,charge_id TEXT NOT NULL REFERENCES payment_charges(id),data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS movements_by_merchant ON payment_movements(merchant_id);
    CREATE TABLE IF NOT EXISTS payment_instruments (id TEXT PRIMARY KEY,merchant_id TEXT NOT NULL,charge_id TEXT NOT NULL REFERENCES payment_charges(id),provider TEXT NOT NULL DEFAULT 'pey',kind TEXT NOT NULL CHECK(kind IN ('qr','push','link')),status TEXT NOT NULL CHECK(status IN ('pending','paid','superseded','expired','failed')),num_ref TEXT NOT NULL,requested_amount_cents INTEGER NOT NULL CHECK(requested_amount_cents > 0),charged_amount_cents INTEGER NOT NULL CHECK(charged_amount_cents > 0),is_test_amount INTEGER NOT NULL DEFAULT 0 CHECK(is_test_amount IN (0,1)),pey_id TEXT,pey_tx TEXT,qr_string TEXT,payment_url TEXT,phone_last4 TEXT,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,paid_at INTEGER,qr_hash TEXT,verify_code TEXT);
    CREATE INDEX IF NOT EXISTS instruments_by_charge ON payment_instruments(merchant_id, charge_id, status);
    CREATE UNIQUE INDEX IF NOT EXISTS instruments_by_pey_id ON payment_instruments(provider, pey_id) WHERE pey_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS instruments_by_pey_tx ON payment_instruments(provider, pey_tx) WHERE pey_tx IS NOT NULL;
    CREATE TABLE IF NOT EXISTS payment_webhook_events (event_key TEXT PRIMARY KEY,provider TEXT NOT NULL DEFAULT 'pey',event_type TEXT NOT NULL,provider_tx_id TEXT,merchant_id TEXT,charge_id TEXT,instrument_id TEXT,outcome TEXT NOT NULL CHECK(outcome IN ('paid','ignored','duplicate','already_paid','orphan','rejected')),payload TEXT NOT NULL,received_at INTEGER NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS webhook_events_by_provider_tx ON payment_webhook_events(provider, provider_tx_id) WHERE provider_tx_id IS NOT NULL AND outcome = 'paid';
    CREATE TABLE IF NOT EXISTS payment_orphan_events (id TEXT PRIMARY KEY,provider TEXT NOT NULL DEFAULT 'pey',provider_tx_id TEXT UNIQUE,event_type TEXT NOT NULL,amount_cents INTEGER NOT NULL,concept TEXT,received_at INTEGER NOT NULL,payload TEXT NOT NULL,resolved_charge_id TEXT REFERENCES payment_charges(id));
    CREATE TABLE IF NOT EXISTS payment_counters (name TEXT PRIMARY KEY, val INTEGER NOT NULL);`);
    // Bases SQLite creadas antes de la verificación de QR: agregar columnas faltantes.
    const instrumentColumns = new Set((await db.prepare('PRAGMA table_info(payment_instruments)').all()).map((column) => column.name));
    if (!instrumentColumns.has('qr_hash')) await db.exec('ALTER TABLE payment_instruments ADD COLUMN qr_hash TEXT');
    if (!instrumentColumns.has('verify_code')) await db.exec('ALTER TABLE payment_instruments ADD COLUMN verify_code TEXT');
    await db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS instruments_by_qr_hash ON payment_instruments(qr_hash) WHERE qr_hash IS NOT NULL;
    CREATE INDEX IF NOT EXISTS instruments_by_verify_code ON payment_instruments(verify_code) WHERE verify_code IS NOT NULL;`);
  }
  await backfillQrVerification(db);

  const peyConfig = config.pey ?? {};
  const origin = config.origin ?? process.env.APP_ORIGIN ?? 'http://127.0.0.1:5173';
  const apiKey = peyConfig.apiKey ?? process.env.PEY_API_KEY ?? '';
  const webhookSecret = peyConfig.webhookSecret ?? process.env.PEY_WEBHOOK_SECRET ?? '';
  const baseUrl = peyConfig.baseUrl ?? process.env.PEY_BASE_URL ?? 'https://api.pey.mx';
  const bankAccountId = peyConfig.bankAccountId ?? process.env.PEY_BANK_ACCOUNT_ID ?? '';
  const testAmountCents = peyConfig.testAmountCents !== undefined
    ? peyConfig.testAmountCents
    : parseTestAmountCents(process.env.PEY_TEST_AMOUNT);
  const testCreditMode = resolveTestCreditMode(peyConfig.testCreditMode ?? process.env.PEY_TEST_CREDIT_MODE);
  const allowTestAmount = peyConfig.allowTestAmount ?? process.env.PEY_ALLOW_TEST_AMOUNT;
  validateTestAmountPolicy({ nodeEnv: config.nodeEnv ?? process.env.NODE_ENV, testAmountCents, allowTestAmount });

  const paidListeners = new Set();
  async function notifyPaid(result) {
    for (const listener of paidListeners) {
      try { await listener({ merchantId: result.merchantId, chargeId: result.chargeId, amountCents: result.movement?.amountCents ?? 0 }); }
      catch (error) { console.error('Aviso de pago no entregado:', error.message); }
    }
  }
  const peyClient = createPeyClient({
    baseUrl,
    apiKey,
    bankAccountId,
    fetchImpl: peyConfig.fetchImpl,
  });

  function peyStatus() {
    const enabled = peyClient.peyEnabled();
    return {
      enabled,
      linksEnabled: enabled && String(origin).startsWith('https://'),
      webhookVerified: Boolean(String(webhookSecret || '').trim()),
      testAmountCents,
      testCreditMode,
    };
  }

  async function state(merchantId) {
    return {
      version: 2,
      charges: (await db.prepare('SELECT data FROM payment_charges WHERE merchant_id=$1 ORDER BY record_order DESC').all(merchantId)).map((row) => JSON.parse(row.data)),
      movements: (await db.prepare('SELECT data FROM payment_movements WHERE merchant_id=$1 ORDER BY record_order DESC').all(merchantId)).map((row) => JSON.parse(row.data)),
      selectedId: null,
    };
  }

  async function requireCharge(merchantId, id) {
    const charge = (await state(merchantId)).charges.find((item) => item.id === id);
    if (!charge) fail(404, 'Cobro no encontrado.');
    return charge;
  }

  return {
    state,
    requireCharge,
    peyStatus,
    validate(input) {
      try {
        createCharge({ version: 2, charges: [], movements: [], selectedId: null }, input);
      } catch (error) {
        fail(400, error.message);
      }
    },
    /** Suscribe a pagos confirmados (webhook o conciliación). Un error del suscriptor no afecta el pago. */
    onPaid(listener) { paidListeners.add(listener); return () => paidListeners.delete(listener); },
    async buyerIds(merchantId) {
      return (await db.prepare('SELECT DISTINCT buyer_user_id AS id FROM payment_charges WHERE merchant_id=$1 AND buyer_user_id IS NOT NULL').all(merchantId)).map((row) => row.id);
    },
    async buyerOf(merchantId, id) {
      const row = await db.prepare('SELECT buyer_user_id AS id FROM payment_charges WHERE merchant_id=$1 AND id=$2').get(merchantId, id);
      if (!row) fail(404, 'Cobro no encontrado.');
      return row.id;
    },
    async create(merchantId, input, buyerUserId = null) {
      let result;
      try {
        result = createCharge(await state(merchantId), input, Date.now(), randomUUID());
      } catch (error) {
        fail(400, error.message);
      }
      const charge = { ...result.charges[0], publicToken: randomBytes(32).toString('base64url') };
      await db.prepare('INSERT INTO payment_charges(id,merchant_id,buyer_user_id,public_token,data) VALUES ($1,$2,$3,$4,$5)').run(charge.id, merchantId, buyerUserId, charge.publicToken, JSON.stringify(charge));
      return charge;
    },
    async cancel(merchantId, id) {
      let next;
      try {
        next = cancelCharge(await state(merchantId), id);
      } catch (error) {
        fail(400, error.message);
      }
      const charge = next.charges.find((item) => item.id === id);
      await db.prepare('UPDATE payment_charges SET data=$1 WHERE id=$2 AND merchant_id=$3').run(JSON.stringify(charge), id, merchantId);
      await db.prepare("UPDATE payment_instruments SET status='superseded' WHERE merchant_id=$1 AND charge_id=$2 AND status='pending'").run(merchantId, id);
      return await state(merchantId);
    },
    async buyerCharges(userId) {
      return await Promise.all((await db.prepare('SELECT merchant_id AS "merchantId",data FROM payment_charges WHERE buyer_user_id=$1 ORDER BY record_order DESC').all(userId)).map(async (row) => {
        const charge = buyerView(JSON.parse(row.data));
        const current = await state(row.merchantId);
        return { merchantId: row.merchantId, charge, status: chargeStatus(charge, current.movements), balanceCents: balanceAmount(charge, current.movements) };
      }));
    },
    async buyerMovements(userId) {
      return (await db.prepare('SELECT c.merchant_id AS "merchantId",c.data AS charge,m.data AS movement FROM payment_movements m JOIN payment_charges c ON c.id=m.charge_id AND c.merchant_id=m.merchant_id WHERE c.buyer_user_id=$1 ORDER BY m.record_order DESC').all(userId)).map((row) => ({ merchantId: row.merchantId, charge: buyerView(JSON.parse(row.charge)), movement: JSON.parse(row.movement) }));
    },
    async publicCharge(token) {
      const row = await db.prepare('SELECT merchant_id AS "merchantId",data FROM payment_charges WHERE public_token=$1').get(token);
      if (!row) fail(404, 'Cobro no disponible.');
      const charge = JSON.parse(row.data);
      const current = await state(row.merchantId);
      const instRow = await db.prepare(
        "SELECT * FROM payment_instruments WHERE merchant_id=$1 AND charge_id=$2 AND status IN ('pending','paid') ORDER BY CASE WHEN status='pending' THEN 0 ELSE 1 END, record_order DESC LIMIT 1"
      ).get(row.merchantId, charge.id);
      return {
        merchantId: row.merchantId,
        charge: { id: charge.id, reference: charge.reference, customer: charge.customer, concept: charge.concept, amountCents: charge.amountCents, expiresAt: charge.expiresAt },
        status: chargeStatus(charge, current.movements),
        balanceCents: balanceAmount(charge, current.movements),
        receivedCents: paidAmount(charge, current.movements),
        instrument: toPublicInstrument(instRow),
        pey: peyStatus(),
      };
    },
    /** Proyección mínima de un QR emitido por PaySafe, para que Guardián decida (docs/guardian.md §4.1). */
    async lookupQr(input, { now = Date.now() } = {}) {
      return lookupQrInstrument(db, input, now);
    },
    async instruments(merchantId, chargeId = null) {
      const rows = chargeId
        ? await db.prepare('SELECT * FROM payment_instruments WHERE merchant_id=$1 AND charge_id=$2 ORDER BY record_order DESC').all(merchantId, chargeId)
        : await db.prepare('SELECT * FROM payment_instruments WHERE merchant_id=$1 ORDER BY record_order DESC').all(merchantId);
      return { instruments: rows.map(toPublicInstrument), pey: peyStatus() };
    },
    async issueInstrument(merchantId, chargeId, input = {}) {
      const current = await state(merchantId);
      const charge = current.charges.find((item) => item.id === chargeId);
      if (!charge) fail(404, 'Cobro no encontrado.');
      return createProviderInstrument({
        db,
        peyClient,
        origin,
        testAmountCents,
        merchantId,
        charge,
        movements: current.movements,
        kind: input.kind || 'qr',
        phone: input.phone,
        amountCents: input.amountCents,
      });
    },
    async issuePublicInstrument(token, input = {}) {
      const row = await db.prepare('SELECT merchant_id AS "merchantId",data FROM payment_charges WHERE public_token=$1').get(token);
      if (!row) fail(404, 'Cobro no disponible.');
      const kind = input.kind || 'qr';
      if (!['qr', 'link'].includes(kind)) fail(400, 'Solo se permite generar QR CoDi o enlace de pago.');
      const charge = JSON.parse(row.data);
      const current = await state(row.merchantId);
      return createProviderInstrument({
        db,
        peyClient,
        origin,
        testAmountCents,
        merchantId: row.merchantId,
        charge,
        movements: current.movements,
        kind,
      });
    },
    async handlePeyWebhook(rawBody, headers, { now = Date.now() } = {}) {
      // Sin secreto no hay forma de probar que el evento viene de PEY: los ids de
      // instrumento son públicos, así que aceptar eventos sin firma permitiría marcar
      // cobros como pagados. Se rechaza siempre.
      if (!String(webhookSecret || '').trim()) {
        return { status: 503, body: { error: 'Webhook de PEY no configurado (falta PEY_WEBHOOK_SECRET).' } };
      }
      let verified;
      try {
        verified = verifyStandardWebhook(webhookSecret, rawBody, headers, { nowMs: now });
      } catch (error) {
        return { status: 401, body: { error: error.message } };
      }
      let evt;
      try {
        evt = JSON.parse(rawBody);
        if (!evt || typeof evt !== 'object' || Array.isArray(evt)) throw new Error();
      } catch {
        return { status: 400, body: { error: 'JSON inválido.' } };
      }

      let headerId = '';
      if (headers) {
        for (const [key, value] of Object.entries(headers)) {
          if (key.toLowerCase() === 'webhook-id') headerId = Array.isArray(value) ? String(value[0] || '') : String(value || '');
        }
      }
      const eventKey = verified?.webhookId
        || headerId.trim()
        || evt.transactionId
        || (evt.paymentLinkId && evt.status ? `${evt.paymentLinkId}:${evt.status}` : '')
        || `wh_${randomUUID()}`;

      const result = await processNormalizedEvent(db, {
        eventKey,
        evt,
        testCreditMode,
        allowOrphan: true,
        now,
      });
      if (result.outcome === 'paid') await notifyPaid(result);
      return {
        status: 200,
        body: {
          ok: true,
          result: result.outcome,
          ...(result.chargeId ? { chargeId: result.chargeId } : {}),
        },
      };
    },
    async reconcile(options = {}) {
      return reconcilePending({
        db,
        peyClient,
        testCreditMode,
        onPaid: notifyPaid,
        ...options,
      });
    },
  };
}

export const transfer = moduleTransfer([
  'payment_charges',
  'payment_movements',
  'payment_instruments',
  'payment_webhook_events',
  'payment_orphan_events',
]);
