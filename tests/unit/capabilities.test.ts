import { describe, it, expect } from 'vitest';
import { localDateTime, wallTimeToUtc } from '../../src/platform/time';
import { hasCapacity, appointmentIcs, type Appointment } from '../../src/features/scheduling/contracts';
import { assessDraft, classifyLink, defaultGuardianRules } from '../../src/features/fraud-shield/contracts';
import { analyze, merchantAnalytics } from '../../src/features/reporting/contracts/analytics';
import { initialPayments } from '../../src/features/payments/initial-data';
function event(start: string, end: string, changes: Partial<Appointment> = {}): Appointment { return { id: 'event', merchantId: 'merchant', buyerId: null, resourceId: 'resource', title: 'Consulta', customer: 'Cliente', startAt: start, endAt: end, timeZone: 'America/Mexico_City', status: 'confirmed', kind: 'appointment', notes: '', version: 1, seriesId: null, chargeId: null, ...changes }; }
describe('calendar time, capacity and portable export', () => {
  it('converts business wall time independently of the browser and rejects DST gaps/ambiguities', () => {
    expect(wallTimeToUtc('2026-12-01T10:00', 'America/Mexico_City')).toBe('2026-12-01T16:00:00.000Z');
    expect(localDateTime('2026-12-01T16:00:00Z', 'America/Mexico_City')).toBe('2026-12-01T10:00');
    expect(() => wallTimeToUtc('2026-03-08T02:30', 'America/Tijuana')).toThrow();
    expect(() => wallTimeToUtc('2026-11-01T01:30', 'America/Tijuana')).toThrow();
    expect(() => wallTimeToUtc('2026-02-29T10:00', 'America/Mexico_City')).toThrow();
  });
  it('uses simultaneous occupancy and half-open intervals, including blocks and cancellations', () => {
    const a = event('2026-12-01T09:00:00Z', '2026-12-01T10:00:00Z'); const b = event('2026-12-01T10:00:00Z', '2026-12-01T11:00:00Z');
    expect(hasCapacity([a, b], a.startAt, b.endAt, 2)).toBe(true);
    expect(hasCapacity([a], a.endAt, b.endAt, 1)).toBe(true);
    expect(hasCapacity([a], a.startAt, a.endAt, 1)).toBe(false);
    expect(hasCapacity([{ ...a, status: 'cancelled' }], a.startAt, a.endAt, 1)).toBe(true);
    expect(hasCapacity([{ ...a, kind: 'block' }], a.startAt, a.endAt, 50)).toBe(false);
  });
  it('exports UTC times and escapes calendar text without injecting extra events', () => {
    const value = appointmentIcs([event('2026-12-01T16:00:00Z', '2026-12-01T17:00:00Z', { title: 'Consulta, revisión\nBEGIN:VEVENT', status: 'cancelled' })]);
    expect(value).toContain('DTSTART:20261201T160000Z'); expect(value).toContain('STATUS:CANCELLED');
    expect(value).toContain('Consulta\\, revisión\\nBEGIN:VEVENT'); expect(value.split('\r\nBEGIN:VEVENT').length).toBe(2);
  });
});
describe('local Guardian policy and link classification', () => {
  it('separates review, hard limits and frequency checks with exact cents', () => {
    expect(assessDraft(500000, defaultGuardianRules).decision).toBe('ALLOW');
    expect(assessDraft(500001, defaultGuardianRules).decision).toBe('REVIEW');
    expect(assessDraft(5000001, defaultGuardianRules).decision).toBe('DENY');
    expect(assessDraft(1, defaultGuardianRules, 20).decision).toBe('REVIEW');
  });
  it('does not accept lookalikes, credentials, extra query data or unsupported protocols', () => {
    const origin = 'https://paysafe.example'; const token = 'a'.repeat(43);
    expect(classifyLink(origin + '/pay/' + token, origin).path).toBe('/pay/' + token);
    for (const url of ['javascript:alert(1)', 'https://user:pass@paysafe.example/pay/' + token, origin + '/pay/' + token + '?other=1']) expect(classifyLink(url, origin).result?.decision).toBe('warning');
    expect(classifyLink('https://paysafe.example.evil.invalid/pay/' + token, origin).result?.decision).toBe('unknown');
  });
});
describe('Analítica over authorized financial projections', () => {
  const now = Date.parse('2026-12-01T18:00:00Z'); const input = merchantAnalytics(initialPayments(now));
  it('adds real movements once, retains partial balances and excludes cancellations from requested totals', () => {
    const result = analyze(input, 'all', 'all', 'America/Mexico_City', now);
    expect(result.receivedCents).toBe(475000); expect(result.requestedCents).toBe(990000); expect(result.outstandingCents).toBe(515000); expect(result.paidRequests).toBe(3); expect(result.movements).toHaveLength(5);
    expect(result.channels.reduce((sum, row) => sum + row.amountCents, 0)).toBe(result.receivedCents);
  });
  it('filters request and movement dates independently and handles an empty channel', () => {
    expect(analyze(input, 'today', 'all', 'America/Mexico_City', now).receivedCents).toBe(380000);
    expect(analyze(input, 'all', 'whatsapp', 'America/Mexico_City', now).receivedCents).toBe(95000);
    expect(analyze({ requests: [], movements: [] }, 'all', 'all', 'America/Mexico_City', now).averageCents).toBe(0);
  });
});
