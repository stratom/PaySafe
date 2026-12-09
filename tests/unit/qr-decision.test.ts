import { describe, expect, it } from 'vitest';
import { isCodiPayload, qrDecision, type QrLookup } from '../../src/features/fraud-shield/contracts';

const now = Date.parse('2026-12-08T12:00:00Z');
const base: QrLookup = { reference: 'CB-10066', amountCents: 15000, balanceCents: 15000, chargedAmountCents: 15000, isTestAmount: false, instrumentStatus: 'pending', chargeStatus: 'pending', expiresAt: '2026-12-08T13:00:00Z' };

describe('Guardián · decisión de Verificar QR', () => {
  it('reconoce solo contenido CoDi (JSON con TYP 20)', () => {
    expect(isCodiPayload('{"TYP":20,"v":{}}')).toBe(true);
    expect(isCodiPayload('{"TYP":"20"}')).toBe(true);
    expect(isCodiPayload('{"TYP":19}')).toBe(false);
    expect(isCodiPayload('https://ejemplo.com')).toBe(false);
    expect(isCodiPayload('null')).toBe(false);
  });
  it('AUTHENTIC solo con instrumento pendiente, cobro abierto y vigente', () => {
    const ok = qrDecision(base, 'Tacos El Güero', now);
    expect(ok).toMatchObject({ decision: 'AUTHENTIC', severity: 'ok', merchantName: 'Tacos El Güero', reference: 'CB-10066', amountCents: 15000 });
    expect(qrDecision({ ...base, chargeStatus: 'partial', balanceCents: 5000 }, 'X', now).decision).toBe('AUTHENTIC');
  });
  it('nunca AUTHENTIC si está pagado, reemplazado, cancelado o vencido', () => {
    expect(qrDecision({ ...base, instrumentStatus: 'paid' }, 'X', now).decision).toBe('ALREADY_PAID');
    expect(qrDecision({ ...base, balanceCents: 0 }, 'X', now).decision).toBe('ALREADY_PAID');
    expect(qrDecision({ ...base, instrumentStatus: 'superseded' }, 'X', now).decision).toBe('NOT_ACTIVE');
    expect(qrDecision({ ...base, instrumentStatus: 'expired' }, 'X', now).decision).toBe('NOT_ACTIVE');
    expect(qrDecision({ ...base, chargeStatus: 'cancelled' }, 'X', now).decision).toBe('NOT_ACTIVE');
    expect(qrDecision({ ...base, expiresAt: '2026-12-08T11:59:59Z' }, 'X', now).decision).toBe('NOT_ACTIVE');
    expect(qrDecision(null, 'X', now)).toMatchObject({ decision: 'UNKNOWN', severity: 'danger' });
    expect(qrDecision(null, 'X', now).merchantName).toBeUndefined();
  });
  it('avisa del monto de prueba y de que el banco muestra al titular', () => {
    const result = qrDecision({ ...base, isTestAmount: true, chargedAmountCents: 1 }, 'X', now);
    expect(result.reasons[0]).toContain('Cobro de prueba');
    expect(result.reasons.join(' ')).toContain('titular');
  });
});
