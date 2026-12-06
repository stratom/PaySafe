import { createHmac, timingSafeEqual } from 'node:crypto';

function decodeSecret(secret) {
  const value = String(secret || '').trim();
  if (!value) throw new Error('PEY_WEBHOOK_SECRET no está configurado.');
  const raw = value.startsWith('whsec_') ? value.slice(6) : value;
  const key = Buffer.from(raw, 'base64');
  if (!key.length) throw new Error('PEY_WEBHOOK_SECRET inválido.');
  return key;
}

function headerValue(headers, name) {
  if (!headers) return '';
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) return Array.isArray(value) ? String(value[0] || '') : String(value || '');
  }
  return '';
}

export function signStandardWebhook(secret, webhookId, timestampSeconds, rawBody) {
  const key = decodeSecret(secret);
  const content = `${webhookId}.${timestampSeconds}.${rawBody}`;
  const signature = createHmac('sha256', key).update(content, 'utf8').digest('base64');
  return `v1,${signature}`;
}

export function verifyStandardWebhook(secret, rawBody, headers, { nowMs = Date.now(), toleranceSeconds = 300 } = {}) {
  const key = decodeSecret(secret);
  const webhookId = headerValue(headers, 'webhook-id').trim();
  const timestampHeader = headerValue(headers, 'webhook-timestamp').trim();
  const signatureHeader = headerValue(headers, 'webhook-signature').trim();
  if (!webhookId || !timestampHeader || !signatureHeader) {
    throw new Error('Faltan encabezados de firma Standard Webhooks.');
  }
  const timestampSec = Number(timestampHeader);
  if (!Number.isInteger(timestampSec) || timestampSec <= 0) {
    throw new Error('Timestamp de webhook inválido.');
  }
  const nowSec = Math.floor(nowMs / 1000);
  if (Math.abs(nowSec - timestampSec) > toleranceSeconds) {
    throw new Error('Timestamp de webhook fuera de tolerancia.');
  }
  const expected = createHmac('sha256', key).update(`${webhookId}.${timestampHeader}.${rawBody}`, 'utf8').digest();
  for (const token of signatureHeader.split(/\s+/)) {
    const [version, encoded] = token.split(',');
    if (version !== 'v1' || !encoded) continue;
    const candidate = Buffer.from(encoded, 'base64');
    if (candidate.length === expected.length && timingSafeEqual(expected, candidate)) {
      return { webhookId, timestampSec };
    }
  }
  throw new Error('Firma de webhook inválida.');
}
