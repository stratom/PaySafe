import { randomBytes } from 'node:crypto';
import { balanceAmount, chargeStatus } from '../contracts/index.ts';
import { transaction } from '../../../platform/server/database.mjs';
import { fail } from '../../../platform/server/http.mjs';
import { normalizePhone10 } from './pey-client.mjs';
import { verificationColumns } from './qr-verification.mjs';

export function parseTestAmountCents(raw) {
  const value = String(raw ?? '').trim();
  if (!value) return null;
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(value)) {
    throw new Error('PEY_TEST_AMOUNT debe ser un importe decimal positivo (ej. 0.01).');
  }
  const [whole, fraction = ''] = value.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents <= 0) {
    throw new Error('PEY_TEST_AMOUNT debe ser mayor a cero.');
  }
  return cents;
}

export function resolveTestCreditMode(raw) {
  const value = String(raw ?? 'requested').trim().toLowerCase();
  if (value === 'requested' || value === 'actual') return value;
  throw new Error('PEY_TEST_CREDIT_MODE debe ser "requested" o "actual".');
}

export function validateTestAmountPolicy({ nodeEnv = process.env.NODE_ENV, testAmountCents, allowTestAmount = process.env.PEY_ALLOW_TEST_AMOUNT } = {}) {
  if (nodeEnv === 'production' && testAmountCents !== null && String(allowTestAmount || '') !== '1') {
    throw new Error('PEY_TEST_AMOUNT no puede usarse en producción sin PEY_ALLOW_TEST_AMOUNT=1.');
  }
}

export function toPublicInstrument(row) {
  if (!row) return null;
  return {
    id: row.id,
    chargeId: row.charge_id,
    kind: row.kind,
    status: row.status,
    requestedAmountCents: Number(row.requested_amount_cents),
    chargedAmountCents: Number(row.charged_amount_cents),
    isTestAmount: Boolean(row.is_test_amount),
    qrString: row.qr_string || null,
    paymentUrl: row.payment_url || null,
    phoneLast4: row.phone_last4 || null,
    createdAt: Number(row.created_at),
    expiresAt: Number(row.expires_at),
    paidAt: row.paid_at === null || row.paid_at === undefined ? null : Number(row.paid_at),
    verifyCode: row.verify_code || null,
  };
}

export async function nextNumRef(db) {
  if (db.dialect === 'postgres') {
    const row = await db.prepare("SELECT nextval('payment_numref_seq') AS ref").get();
    return String(row.ref);
  }
  const existing = await db.prepare("SELECT val FROM payment_counters WHERE name='num_ref'").get();
  if (!existing) {
    await db.prepare("INSERT INTO payment_counters(name, val) VALUES ('num_ref', 1001)").run();
    return '1001';
  }
  const next = Number(existing.val) >= 9_999_999 ? 1000 : Number(existing.val) + 1;
  await db.prepare("UPDATE payment_counters SET val=$1 WHERE name='num_ref'").run(next);
  return String(next);
}

export async function issueInstrument({
  db,
  peyClient,
  origin,
  testAmountCents = null,
  merchantId,
  charge,
  movements,
  kind,
  phone,
  amountCents,
  now = Date.now(),
}) {
  if (!['qr', 'push', 'link'].includes(kind)) fail(400, 'Tipo de instrumento inválido: usa qr, push o link.');
  if (!peyClient.peyEnabled()) fail(503, 'La pasarela PEY no está configurada.');

  const status = chargeStatus(charge, movements, now);
  if (status === 'cancelled') fail(409, 'La solicitud está cancelada.');
  if (status === 'paid') fail(409, 'Esta solicitud ya está pagada.');
  if (status === 'expired') fail(409, 'La solicitud venció.');

  const balance = balanceAmount(charge, movements);
  const requestedAmountCents = amountCents === undefined || amountCents === null ? balance : Number(amountCents);
  if (!Number.isSafeInteger(requestedAmountCents) || requestedAmountCents <= 0 || requestedAmountCents > balance) {
    fail(400, 'El importe del instrumento debe ser positivo y no exceder el saldo pendiente.');
  }

  let normalizedPhone = null;
  if (kind === 'push') {
    normalizedPhone = normalizePhone10(phone || charge.phone);
    if (!normalizedPhone) fail(400, 'Se requiere un celular de 10 dígitos ligado a CoDi.');
  }
  if (kind === 'link' && !String(origin || '').startsWith('https://')) {
    fail(400, 'Los enlaces de pago requieren que APP_ORIGIN use HTTPS.');
  }

  const chargedAmountCents = testAmountCents ?? requestedAmountCents;
  const isTestAmount = testAmountCents !== null ? 1 : 0;
  const phoneLast4 = normalizedPhone ? normalizedPhone.slice(-4) : null;

  const existing = (await db.prepare(
    "SELECT * FROM payment_instruments WHERE merchant_id=$1 AND charge_id=$2 AND status='pending' AND expires_at > $3 ORDER BY record_order DESC"
  ).all(merchantId, charge.id, now)).find((row) =>
    row.kind === kind &&
    Number(row.requested_amount_cents) === requestedAmountCents &&
    Number(row.charged_amount_cents) === chargedAmountCents &&
    (kind !== 'push' || row.phone_last4 === phoneLast4)
  );
  if (existing) return toPublicInstrument(existing);

  const chargeExpiryMs = Date.parse(charge.expiresAt);
  const expiresAtMs = Math.min(chargeExpiryMs, now + 3_600_000);
  const expirationSeconds = Math.max(360, Math.floor((expiresAtMs - now) / 1000));
  const instrumentId = `inst_${randomBytes(8).toString('hex')}`;
  const numRef = await transaction(db, async () => await nextNumRef(db));

  const metadata = {
    chargeId: charge.id,
    instrumentId,
    merchantId,
    reference: String(charge.reference || '').slice(0, 40),
    ...(isTestAmount ? { testMode: 1 } : {}),
  };

  let peyId = null;
  let peyTx = null;
  let qrString = null;
  let paymentUrl = null;

  try {
    if (kind === 'qr') {
      const response = await peyClient.createQr({
        amountCents: chargedAmountCents,
        concept: charge.concept,
        numRef,
        expirationSeconds,
        metadata,
      });
      peyId = response.id || null;
      qrString = response.qrString || null;
    } else if (kind === 'push') {
      const response = await peyClient.createPush({
        amountCents: chargedAmountCents,
        phone: normalizedPhone,
        concept: charge.concept,
        numRef,
        expirationSeconds,
        metadata,
      });
      peyId = response.codiId || null;
      peyTx = response.transactionId || null;
    } else {
      const publicPath = `${String(origin).replace(/\/$/, '')}/pay/${encodeURIComponent(charge.publicToken)}`;
      const response = await peyClient.createPaymentLink({
        amountCents: chargedAmountCents,
        successUrl: `${publicPath}?paid=1`,
        backUrl: publicPath,
        clientReferenceId: charge.id,
        metadata,
      });
      peyId = response.id || null;
      paymentUrl = response.url || null;
    }
  } catch (error) {
    const statusCode = error?.status && error.status >= 400 && error.status < 500 ? error.status : 502;
    fail(statusCode, error?.message || 'No fue posible crear el instrumento en PEY.');
  }

  const verification = verificationColumns(kind, qrString);
  await transaction(db, async () => {
    await db.lock('merchant:' + merchantId);
    await db.prepare(
      "UPDATE payment_instruments SET status='superseded' WHERE merchant_id=$1 AND charge_id=$2 AND status='pending'"
    ).run(merchantId, charge.id);
    await db.prepare(
      'INSERT INTO payment_instruments (id,merchant_id,charge_id,provider,kind,status,num_ref,requested_amount_cents,charged_amount_cents,is_test_amount,pey_id,pey_tx,qr_string,payment_url,phone_last4,created_at,expires_at,paid_at,qr_hash,verify_code) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)'
    ).run(
      instrumentId,
      merchantId,
      charge.id,
      'pey',
      kind,
      'pending',
      numRef,
      requestedAmountCents,
      chargedAmountCents,
      isTestAmount,
      peyId,
      peyTx,
      qrString,
      paymentUrl,
      phoneLast4,
      now,
      expiresAtMs,
      null,
      verification.qrHash,
      verification.verifyCode
    );
  });

  const saved = await db.prepare('SELECT * FROM payment_instruments WHERE id=$1').get(instrumentId);
  return toPublicInstrument(saved);
}
