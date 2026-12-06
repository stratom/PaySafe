import { describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { sanitizeConcept, normalizePhone10, centsToPesos, pesosToCents } from '../../src/features/payments/server/pey-client.mjs';
import { signStandardWebhook, verifyStandardWebhook } from '../../src/features/payments/server/webhook-signature.mjs';
import { parseTestAmountCents, resolveTestCreditMode, validateTestAmountPolicy } from '../../src/features/payments/server/instruments.mjs';
import { txToEvent, paidAtMilliseconds } from '../../src/features/payments/server/reconciliation.mjs';

describe('PEY motor unit helpers', () => {
  it('sanitizes concept to 40 allowed chars and normalizes 10-digit MX phone', () => {
    expect(sanitizeConcept('Pago *especial* #123 — para Doña María de la Concepción López')).toBe('Pago especial #123  para Doña María de l');
    expect(sanitizeConcept('***')).toBe('Pago');
    expect(normalizePhone10('+52 55 1234-5678')).toBe('5512345678');
    expect(normalizePhone10('12345')).toBeNull();
  });

  it('converts between integer cents and pesos accurately', () => {
    expect(centsToPesos(14950)).toBe(149.5);
    expect(centsToPesos(1)).toBe(0.01);
    expect(pesosToCents(149.5)).toBe(14950);
    expect(pesosToCents('0.01')).toBe(1);
    expect(pesosToCents(0)).toBeNull();
    expect(pesosToCents(-5)).toBeNull();
  });

  it('validates PEY_TEST_AMOUNT and production safety policy', () => {
    expect(parseTestAmountCents('')).toBeNull();
    expect(parseTestAmountCents('0.01')).toBe(1);
    expect(() => parseTestAmountCents('0.00')).toThrow();
    expect(() => parseTestAmountCents('abc')).toThrow();
    expect(resolveTestCreditMode(undefined)).toBe('requested');
    expect(resolveTestCreditMode('actual')).toBe('actual');
    expect(() => resolveTestCreditMode('other')).toThrow();
    expect(() => validateTestAmountPolicy({ nodeEnv: 'production', testAmountCents: 1, allowTestAmount: '0' })).toThrow();
    expect(() => validateTestAmountPolicy({ nodeEnv: 'production', testAmountCents: 1, allowTestAmount: '1' })).not.toThrow();
  });

  it('signs and verifies Standard Webhooks signatures', () => {
    const secret = `whsec_${randomBytes(24).toString('base64')}`;
    const nowMs = 1_800_000_000_000;
    const ts = Math.floor(nowMs / 1000);
    const rawBody = JSON.stringify({ type: 'codi.qr.payment_received', amount: 0.01, codiQrId: 'qr_1' });
    const sig = signStandardWebhook(secret, 'msg_1', ts, rawBody);

    expect(verifyStandardWebhook(secret, rawBody, {
      'webhook-id': 'msg_1',
      'webhook-timestamp': String(ts),
      'webhook-signature': sig,
    }, { nowMs })).toEqual({ webhookId: 'msg_1', timestampSec: ts });

    expect(() => verifyStandardWebhook(secret, `${rawBody} `, {
      'webhook-id': 'msg_1',
      'webhook-timestamp': String(ts),
      'webhook-signature': sig,
    }, { nowMs })).toThrow(/inválida/i);

    expect(() => verifyStandardWebhook(secret, rawBody, {
      'webhook-id': 'msg_1',
      'webhook-timestamp': String(ts - 400),
      'webhook-signature': sig,
    }, { nowMs })).toThrow(/tolerancia/i);
  });

  it('normalizes GET /transaction/api-key rows into webhook events via txToEvent', () => {
    expect(txToEvent({
      id: 'tx-qr-1',
      status: 'PAID',
      amount: 125,
      amountBreakdown: { base: 123 },
      payableType: 'API_CODI_QR',
      payableId: 'qr-123',
      description: 'Venta',
      datePaid: 1_800_000_000,
      dateCreated: 1_799_999_900,
      metadata: { chargeId: 'c1' },
    })).toEqual({
      type: 'codi.qr.payment_received',
      status: 'paid',
      amount: 123,
      transactionId: 'tx-qr-1',
      datePaid: 1_800_000_000,
      dateCreated: 1_799_999_900,
      metadata: { chargeId: 'c1' },
      concept: 'Venta',
      payableId: 'qr-123',
      codiQrId: 'qr-123',
    });

    expect(txToEvent({
      id: 'tx-pn-id',
      transactionId: 'tx-pn-1',
      status: 'PENDING',
      amount: 52,
      payableType: 'API_CODI_PN',
      payableId: 'codi-456',
      description: 'Cobro',
    }).type).toBe('codi.pn.payment_received');

    expect(txToEvent({
      id: 'tx-link-1',
      status: 'PAID',
      amount: 21,
      payableType: 'PAYMENT_LINK',
      payableId: 'link-789',
    }).paymentLinkId).toBe('link-789');

    expect(paidAtMilliseconds(1_800_000_000)).toBe(1_800_000_000_000);
    expect(paidAtMilliseconds('2026-12-05T12:00:00.000Z')).toBe(Date.parse('2026-12-05T12:00:00.000Z'));
  });
});
