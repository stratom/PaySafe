// Huella y código corto de los QR CoDi emitidos por PaySafe (docs/guardian.md §4.1).
// payments solo reconoce sus propios instrumentos; la decisión mostrada al cliente es de Guardián.
import { createHash, randomBytes } from 'node:crypto';
import { balanceAmount, chargeStatus } from '../contracts/index.ts';

// Base32 de Crockford: sin I, L, O ni U para evitar confusiones al leer o dictar el código.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{6}$/;
const MAX_QR_LENGTH = 4096;

/** Huella SHA-256 del contenido exacto del QR (sin espacios externos). */
export function qrFingerprint(qrString) {
  return createHash('sha256').update(String(qrString).trim(), 'utf8').digest('hex');
}

/** Código aleatorio de 6 caracteres (30 bits). 256 es múltiplo de 32, así que no hay sesgo. */
export function newVerifyCode() {
  const bytes = randomBytes(6);
  let code = '';
  for (const byte of bytes) code += ALPHABET[byte % 32];
  return code;
}

/** Normaliza lo que escribe una persona: mayúsculas, sin espacios ni guiones, O→0 e I/L→1. */
export function normalizeVerifyCode(raw) {
  const value = String(raw ?? '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return CODE_PATTERN.test(value) ? value : null;
}

export function normalizeReference(raw) {
  const value = String(raw ?? '').trim().toUpperCase().replace(/\s+/g, '');
  return /^CB-\d{1,12}$/.test(value) ? value : null;
}

/** Columnas de verificación para un instrumento nuevo; solo los QR las llevan. */
export function verificationColumns(kind, qrString) {
  if (kind !== 'qr' || !qrString) return { qrHash: null, verifyCode: null };
  return { qrHash: qrFingerprint(qrString), verifyCode: newVerifyCode() };
}

/** Completa huella y código de QR emitidos antes de esta capacidad. Idempotente y seguro entre procesos. */
export async function backfillQrVerification(db) {
  const rows = await db.prepare(
    "SELECT id, qr_string FROM payment_instruments WHERE kind='qr' AND qr_string IS NOT NULL AND (qr_hash IS NULL OR verify_code IS NULL)"
  ).all();
  let updated = 0;
  for (const row of rows) {
    try {
      await db.prepare('UPDATE payment_instruments SET qr_hash=COALESCE(qr_hash,$1), verify_code=COALESCE(verify_code,$2) WHERE id=$3')
        .run(qrFingerprint(row.qr_string), newVerifyCode(), row.id);
      updated++;
    } catch (error) {
      // Una huella repetida no debe impedir el arranque; ese instrumento simplemente no será verificable.
      console.error('No se pudo completar la verificación del instrumento', row.id, error.message);
    }
  }
  return { updated };
}

/**
 * Busca un QR emitido por PaySafe por su contenido exacto o por referencia + código.
 * Devuelve una proyección mínima o null si no hay exactamente una coincidencia.
 * Nunca incluye nota, cliente, teléfono, IDs de PEY ni datos de otros cobros.
 */
export async function lookupQrInstrument(db, input = {}, now = Date.now()) {
  let rows;
  let method;
  let reference = null;
  if (input.qr !== undefined) {
    const text = String(input.qr ?? '').trim();
    if (!text || text.length > MAX_QR_LENGTH) return null;
    method = 'qr';
    rows = await db.prepare("SELECT * FROM payment_instruments WHERE qr_hash=$1 AND kind='qr'").all(qrFingerprint(text));
  } else {
    const code = normalizeVerifyCode(input.code);
    reference = normalizeReference(input.reference);
    if (!code || !reference) return null;
    method = 'code';
    rows = await db.prepare("SELECT * FROM payment_instruments WHERE verify_code=$1 AND kind='qr'").all(code);
  }

  const matches = [];
  for (const row of rows) {
    const chargeRow = await db.prepare('SELECT data FROM payment_charges WHERE id=$1 AND merchant_id=$2').get(row.charge_id, row.merchant_id);
    if (!chargeRow) continue;
    const charge = JSON.parse(chargeRow.data);
    if (reference && String(charge.reference).toUpperCase() !== reference) continue;
    matches.push({ row, charge });
  }
  // Un código de 30 bits puede repetirse entre comercios; si hay ambigüedad no se afirma nada.
  if (matches.length !== 1) return null;

  const [{ row, charge }] = matches;
  const movements = (await db.prepare('SELECT data FROM payment_movements WHERE merchant_id=$1 AND charge_id=$2').all(row.merchant_id, charge.id))
    .map((item) => JSON.parse(item.data));
  const expiresAtMs = Number(row.expires_at);
  const instrumentStatus = row.status === 'pending' && expiresAtMs <= now ? 'expired' : row.status;
  return {
    method,
    merchantId: row.merchant_id,
    instrumentId: row.id,
    reference: charge.reference,
    amountCents: charge.amountCents,
    balanceCents: balanceAmount(charge, movements),
    chargedAmountCents: Number(row.charged_amount_cents),
    isTestAmount: Boolean(row.is_test_amount),
    instrumentStatus,
    chargeStatus: chargeStatus(charge, movements, now),
    expiresAt: new Date(Math.min(expiresAtMs, Date.parse(charge.expiresAt))).toISOString(),
  };
}
