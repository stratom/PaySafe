import { describe, expect, it } from 'vitest';
import { summarizePersonalRequests } from '../../src/features/reporting/contracts';
import type { PersonalCharge, ChargeStatus } from '../../src/features/payments/contracts';
const now = Date.parse('2026-12-01T18:00:00Z');
function request(status: ChargeStatus, amountCents: number, balanceCents: number, expired = false): PersonalCharge {
  return { merchantId: 'merchant', merchantName: 'Comercio', timeZone: 'America/Mexico_City', status, balanceCents, charge: { id: status, reference: status, customer: 'Cliente', phone: '', concept: 'Servicio', amountCents, channel: 'business-qr', createdAt: new Date(now - 600000).toISOString(), expiresAt: new Date(now + (expired ? -60000 : 60000)).toISOString() } };
}
describe('indicadores personales', () => {
  it('keeps a complete zero state for new accounts', () => {
    expect(summarizePersonalRequests([], now)).toEqual({ pending: 0, balanceCents: 0, withPayments: 0, expired: 0 });
  });
  it('includes expired balances, excludes cancelled debt and does not count partials as paid in full', () => {
    const data = [request('pending', 10001, 10001), request('partial', 10000, 5000), request('paid', 20000, 0, true), request('expired', 500, 500, true), request('cancelled', 90000, 90000)];
    expect(summarizePersonalRequests(data, now)).toEqual({ pending: 2, balanceCents: 15501, withPayments: 2, expired: 1 });
    expect(summarizePersonalRequests([request('partial', 10000, 1, true)], now)).toEqual({ pending: 0, balanceCents: 1, withPayments: 1, expired: 1 });
  });
});
