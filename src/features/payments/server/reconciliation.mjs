import { randomUUID } from 'node:crypto';
import { balanceAmount } from '../contracts/index.ts';
import { transaction } from '../../../platform/server/database.mjs';
import { pesosToCents } from './pey-client.mjs';

export function paidAtMilliseconds(datePaid) {
  if (datePaid === undefined || datePaid === null || datePaid === '') return null;
  const numeric = Number(datePaid);
  if (Number.isFinite(numeric)) return numeric < 1_000_000_000_000 ? numeric * 1000 : numeric;
  const parsed = Date.parse(datePaid);
  return Number.isFinite(parsed) ? parsed : null;
}

export function txToEvent(tx) {
  const payableType = tx.payableType;
  const payableId = tx.payableId;
  const type = payableType === 'PAYMENT_LINK'
    ? 'payment_link.status_updated'
    : payableType === 'API_CODI_PN'
      ? 'codi.pn.payment_received'
      : 'codi.qr.payment_received';
  return {
    type,
    status: tx.status === 'PAID' || tx.datePaid ? 'paid' : 'pending',
    amount: tx.amountBreakdown?.base ?? tx.amount,
    transactionId: tx.transactionId || tx.id,
    datePaid: tx.datePaid,
    dateCreated: tx.dateCreated,
    metadata: tx.metadata,
    concept: tx.description,
    payableId,
    ...(payableType === 'PAYMENT_LINK' ? { paymentLinkId: payableId } : {}),
    ...(payableType !== 'PAYMENT_LINK' && payableType !== 'API_CODI_PN' ? { codiQrId: payableId } : {}),
  };
}

function eventAmountCents(evt) {
  if (evt.amount !== undefined && evt.amount !== null) return pesosToCents(evt.amount);
  if (Array.isArray(evt.transactions) && evt.transactions.length) {
    const sum = evt.transactions.reduce((acc, item) => acc + Number(item?.amountBreakdown?.base ?? item?.amount ?? 0), 0);
    return pesosToCents(sum);
  }
  return null;
}

function sanitizeEventPayload(evt) {
  const safe = {
    type: evt.type ?? null,
    status: evt.status ?? null,
    amount: evt.amount ?? null,
    codiQrId: evt.codiQrId ?? null,
    paymentLinkId: evt.paymentLinkId ?? null,
    payableId: evt.payableId ?? null,
    clientReferenceId: evt.clientReferenceId ?? null,
    transactionId: evt.transactionId ?? null,
    numRef: evt.numRef ?? null,
    datePaid: evt.datePaid ?? null,
    concept: evt.concept ?? null,
    metadata: evt.metadata?.externalMetadata ?? evt.metadata ?? null,
  };
  if (Array.isArray(evt.transactions)) {
    safe.transactions = evt.transactions.map((item) => ({
      transactionId: item?.transactionId ?? null,
      amount: item?.amountBreakdown?.base ?? item?.amount ?? null,
      datePaid: item?.datePaid ?? null,
      metadata: item?.metadata?.externalMetadata ?? item?.metadata ?? null,
    }));
  }
  return safe;
}

async function findInstrumentFor(db, evt, amountCents, paidAtMs) {
  const ext = { ...(evt.metadata || {}), ...(evt.metadata?.externalMetadata || {}) };
  const txMeta = evt.transactions?.[0]?.metadata;
  const txExt = { ...(txMeta || {}), ...(txMeta?.externalMetadata || {}) };
  const ownRef = Boolean(ext.instrumentId || txExt.instrumentId || ext.chargeId || txExt.chargeId || evt.clientReferenceId);

  const validTiming = (row) => Boolean(row) && (!paidAtMs || paidAtMs >= Number(row.created_at) - 120_000);
  const pickBest = (rows) => rows.find((row) => row.status === 'pending' && validTiming(row))
    || rows.find((row) => row.status !== 'paid' && validTiming(row))
    || rows.find(validTiming)
    || null;

  const instrumentId = ext.instrumentId || txExt.instrumentId;
  if (instrumentId) {
    const row = await db.prepare('SELECT * FROM payment_instruments WHERE id=$1').get(instrumentId);
    return validTiming(row) ? row : null;
  }

  const chargeId = ext.chargeId || txExt.chargeId || evt.clientReferenceId;
  if (chargeId) {
    const rows = await db.prepare('SELECT * FROM payment_instruments WHERE charge_id=$1 ORDER BY record_order DESC').all(chargeId);
    const peyMatch = rows.find((row) =>
      validTiming(row) &&
      ((evt.paymentLinkId && row.pey_id === evt.paymentLinkId) ||
       (evt.codiQrId && row.pey_id === evt.codiQrId) ||
       (evt.payableId && (row.pey_id === evt.payableId || row.pey_tx === evt.payableId)) ||
       (evt.transactionId && row.pey_tx === evt.transactionId))
    );
    return peyMatch || pickBest(rows);
  }

  if (ownRef) return null;

  if (evt.paymentLinkId) {
    const row = await db.prepare("SELECT * FROM payment_instruments WHERE provider='pey' AND pey_id=$1").get(evt.paymentLinkId);
    if (validTiming(row)) return row;
  }
  if (evt.codiQrId) {
    const row = await db.prepare("SELECT * FROM payment_instruments WHERE provider='pey' AND pey_id=$1").get(evt.codiQrId);
    if (validTiming(row)) return row;
  }
  if (evt.payableId) {
    const row = await db.prepare("SELECT * FROM payment_instruments WHERE provider='pey' AND (pey_id=$1 OR pey_tx=$1)").get(evt.payableId);
    if (validTiming(row)) return row;
  }
  if (evt.transactionId) {
    const row = await db.prepare("SELECT * FROM payment_instruments WHERE provider='pey' AND pey_tx=$1").get(evt.transactionId);
    if (validTiming(row)) return row;
  }
  if (evt.numRef && amountCents) {
    const rows = await db.prepare(
      "SELECT * FROM payment_instruments WHERE provider='pey' AND num_ref=$1 AND charged_amount_cents=$2 AND status IN ('pending','superseded') ORDER BY record_order DESC"
    ).all(String(evt.numRef), amountCents);
    if (rows.length === 1 && validTiming(rows[0])) return rows[0];
  }
  return null;
}

async function recordWebhookEvent(db, { eventKey, eventType, providerTxId = null, merchantId = null, chargeId = null, instrumentId = null, outcome, payload, now }) {
  await db.prepare(
    'INSERT INTO payment_webhook_events (event_key,provider,event_type,provider_tx_id,merchant_id,charge_id,instrument_id,outcome,payload,received_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)'
  ).run(eventKey, 'pey', eventType, outcome === 'paid' ? providerTxId : null, merchantId, chargeId, instrumentId, outcome, JSON.stringify(payload), now);
}

async function recordOrphan(db, { providerTxId, eventType, amountCents, concept, payload, now }) {
  const id = `orp_${randomUUID()}`;
  if (providerTxId) {
    const existing = await db.prepare('SELECT id FROM payment_orphan_events WHERE provider_tx_id=$1').get(providerTxId);
    if (existing) return existing.id;
  }
  await db.prepare(
    'INSERT INTO payment_orphan_events (id,provider,provider_tx_id,event_type,amount_cents,concept,received_at,payload,resolved_charge_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)'
  ).run(id, 'pey', providerTxId, eventType, amountCents, concept || null, now, JSON.stringify(payload), null);
  return id;
}

export async function processNormalizedEvent(db, { eventKey, evt, testCreditMode = 'requested', allowOrphan = true, now = Date.now() }) {
  const providerTxId = evt.transactionId || evt.transactions?.[0]?.transactionId || null;
  const eventType = String(evt.type || 'unknown');
  const safePayload = sanitizeEventPayload(evt);

  return transaction(db, async () => {
    await db.lock('pey:event:' + (providerTxId || eventKey));

    const seen = await db.prepare('SELECT event_key, outcome FROM payment_webhook_events WHERE event_key=$1').get(eventKey);
    if (seen) return { outcome: 'duplicate', eventKey };

    if (eventType === 'payment_link.status_updated' && evt.status !== 'paid') {
      await recordWebhookEvent(db, { eventKey, eventType, outcome: 'ignored', payload: safePayload, now });
      return { outcome: 'ignored', status: evt.status };
    }
    if (!/payment_received|status_updated/.test(eventType)) {
      await recordWebhookEvent(db, { eventKey, eventType, outcome: 'ignored', payload: safePayload, now });
      return { outcome: 'ignored' };
    }

    if (providerTxId) {
      const prior = await db.prepare(
        "SELECT charge_id, merchant_id FROM payment_webhook_events WHERE provider='pey' AND provider_tx_id=$1 AND outcome='paid'"
      ).get(providerTxId);
      if (prior) {
        await recordWebhookEvent(db, {
          eventKey, eventType, merchantId: prior.merchant_id, chargeId: prior.charge_id,
          outcome: 'already_paid', payload: safePayload, now,
        });
        return { outcome: 'already_paid', chargeId: prior.charge_id };
      }
    }

    const amountCents = eventAmountCents(evt);
    const paidAtMs = paidAtMilliseconds(evt.datePaid ?? evt.transactions?.[0]?.datePaid);
    const inst = await findInstrumentFor(db, evt, amountCents, paidAtMs);

    if (!inst) {
      if (!allowOrphan) return { outcome: 'ignored_foreign' };
      await recordOrphan(db, {
        providerTxId, eventType, amountCents: amountCents ?? 0, concept: evt.concept, payload: safePayload, now,
      });
      await recordWebhookEvent(db, { eventKey, eventType, outcome: 'orphan', payload: safePayload, now });
      return { outcome: 'orphan' };
    }

    if (inst.status === 'paid') {
      await recordWebhookEvent(db, {
        eventKey, eventType, merchantId: inst.merchant_id, chargeId: inst.charge_id, instrumentId: inst.id,
        outcome: 'already_paid', payload: safePayload, now,
      });
      return { outcome: 'already_paid', chargeId: inst.charge_id };
    }

    await db.lock('merchant:' + inst.merchant_id);

    const chargeRow = await db.prepare('SELECT data FROM payment_charges WHERE id=$1 AND merchant_id=$2').get(inst.charge_id, inst.merchant_id);
    if (!chargeRow || !amountCents) {
      if (!allowOrphan) return { outcome: 'ignored_foreign' };
      await recordOrphan(db, {
        providerTxId, eventType, amountCents: amountCents ?? 0, concept: evt.concept, payload: safePayload, now,
      });
      await recordWebhookEvent(db, {
        eventKey, eventType, merchantId: inst.merchant_id, chargeId: inst.charge_id, instrumentId: inst.id,
        outcome: 'orphan', payload: safePayload, now,
      });
      return { outcome: 'orphan' };
    }

    const charge = JSON.parse(chargeRow.data);
    const movements = (await db.prepare('SELECT data FROM payment_movements WHERE merchant_id=$1 AND charge_id=$2').all(inst.merchant_id, inst.charge_id))
      .map((row) => JSON.parse(row.data));
    const outstanding = balanceAmount(charge, movements);

    if (charge.cancelledAt || outstanding <= 0) {
      if (allowOrphan) {
        await recordOrphan(db, {
          providerTxId, eventType, amountCents, concept: evt.concept, payload: safePayload, now,
        });
      }
      await recordWebhookEvent(db, {
        eventKey, eventType, merchantId: inst.merchant_id, chargeId: inst.charge_id, instrumentId: inst.id,
        outcome: 'orphan', payload: safePayload, now,
      });
      return { outcome: 'orphan', reason: 'charge_unavailable' };
    }

    const isTest = Number(inst.is_test_amount) === 1;
    if (isTest && amountCents !== Number(inst.charged_amount_cents)) {
      if (allowOrphan) {
        await recordOrphan(db, {
          providerTxId, eventType, amountCents, concept: evt.concept, payload: safePayload, now,
        });
      }
      await recordWebhookEvent(db, {
        eventKey, eventType, merchantId: inst.merchant_id, chargeId: inst.charge_id, instrumentId: inst.id,
        outcome: 'orphan', payload: safePayload, now,
      });
      return { outcome: 'orphan', reason: 'test_amount_mismatch' };
    }

    const creditCents = isTest
      ? (testCreditMode === 'actual' ? amountCents : Math.min(Number(inst.requested_amount_cents), outstanding))
      : amountCents;

    const providerReference = providerTxId || `pey_${inst.id}_${now}`;
    if (movements.some((item) => item.providerReference === providerReference)) {
      await recordWebhookEvent(db, {
        eventKey, eventType, merchantId: inst.merchant_id, chargeId: inst.charge_id, instrumentId: inst.id,
        outcome: 'already_paid', payload: safePayload, now,
      });
      return { outcome: 'already_paid', chargeId: inst.charge_id };
    }

    const method = inst.kind === 'qr' ? 'CoDi QR' : inst.kind === 'push' ? 'CoDi Push' : 'Enlace de pago';
    const movement = {
      id: randomUUID(),
      chargeId: charge.id,
      amountCents: creditCents,
      receivedAt: new Date(paidAtMs || now).toISOString(),
      providerReference,
      method,
      ...(isTest ? { isTestPayment: true, providerChargedCents: amountCents, requestedAmountCents: Number(inst.requested_amount_cents) } : {}),
    };

    await db.prepare('INSERT INTO payment_movements(id,merchant_id,charge_id,data) VALUES ($1,$2,$3,$4)').run(movement.id, inst.merchant_id, charge.id, JSON.stringify(movement));
    await db.prepare("UPDATE payment_instruments SET status='paid', paid_at=$1 WHERE id=$2").run(paidAtMs || now, inst.id);
    await recordWebhookEvent(db, {
      eventKey, eventType, providerTxId, merchantId: inst.merchant_id, chargeId: inst.charge_id, instrumentId: inst.id,
      outcome: 'paid', payload: safePayload, now,
    });

    return { outcome: 'paid', merchantId: inst.merchant_id, chargeId: charge.id, instrumentId: inst.id, movement };
  });
}

export async function reconcilePending({
  db,
  peyClient,
  testCreditMode = 'requested',
  chargeId = null,
  merchantId = null,
  onPaid = null,
  now = Date.now(),
} = {}) {
  if (!peyClient?.peyEnabled()) return { checked: 0, matched: 0 };

  const pendings = chargeId && merchantId
    ? await db.prepare("SELECT created_at FROM payment_instruments WHERE provider='pey' AND merchant_id=$1 AND charge_id=$2 AND status='pending'").all(merchantId, chargeId)
    : await db.prepare("SELECT created_at FROM payment_instruments WHERE provider='pey' AND status='pending' AND created_at >= $1").all(now - 2 * 3600_000);

  if (!pendings.length) return { checked: 0, matched: 0 };

  const oldestMs = Math.min(...pendings.map((row) => Number(row.created_at))) - 3_600_000;
  let checked = 0;
  let matched = 0;
  let nextToken = undefined;
  const seenTokens = new Set();
  for (let pageNo = 0; pageNo < 3; pageNo++) {
    const page = await peyClient.listTransactions(nextToken);
    const items = Array.isArray(page?.items) ? page.items : [];
    for (const tx of items) {
      if (tx.status !== 'PAID') continue;
      checked++;
      const evt = txToEvent(tx);
      const keyId = tx.transactionId || tx.id;
      if (!keyId) continue;
      const result = await processNormalizedEvent(db, {
        eventKey: `tx_${keyId}`,
        evt,
        testCreditMode,
        allowOrphan: false,
        now,
      });
      if (result.outcome === 'paid') { matched++; await onPaid?.(result); }
    }
    const token = page?.nextToken || null;
    const lastCreatedMs = paidAtMilliseconds(items.at(-1)?.dateCreated);
    if (!token || seenTokens.has(token) || (lastCreatedMs && lastCreatedMs < oldestMs)) break;
    seenTokens.add(token);
    nextToken = token;
  }
  return { checked, matched };
}
