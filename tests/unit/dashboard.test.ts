import { describe, it, expect } from 'vitest';
import { initialPayments } from '../../src/features/payments/initial-data';
import { balanceAmount, cancelCharge, chargeStatus, createCharge, dateKey, filterCharges, isPaymentsState, parseAmount, type NewChargeInput } from '../../src/features/payments/contracts';
import { summarizeCollections } from '../../src/features/reporting/contracts';
import { readState } from '../../src/platform/persistence';
import { toCsv } from '../../src/platform/download';
import { composeMessage, isSharingState, whatsappLink } from '../../src/features/whatsapp/contracts';
import { initialSettings, isMerchantSettings, settingsError } from '../../src/features/merchant/contracts';

const now = Date.parse('2026-12-01T18:00:00Z');
const seed = () => initialPayments(now);
const input: NewChargeInput = { customer: 'Ana', concept: 'Servicio', phone: '', amountCents: 5025, channel: 'counter', expiresInMinutes: 30 };
describe('cobros y movimientos', () => {
  it('parses decimal amounts into exact cents and rejects malformed amounts', () => {
    expect(parseAmount('50.25')).toBe(5025); expect(parseAmount('0.01')).toBe(1);
    for (const value of ['0', '-1', '1.001', '1e3', '1,000', '', 'Infinity']) expect(parseAmount(value)).toBeNull();
  });
  it('creates a selected charge without modifying received payments', () => {
    const state = seed(); const next = createCharge(state, input, now, 'new-id');
    expect(next.charges[0]).toMatchObject({ id: 'new-id', reference: 'CB-10055', amountCents: 5025, expiresAt: new Date(now + 1800000).toISOString() });
    expect(next.selectedId).toBe('new-id'); expect(next.movements).toEqual(state.movements);
    expect(state.charges).toHaveLength(9); expect(isPaymentsState(next)).toBe(true);
    expect(() => createCharge(state, { ...input, amountCents: 0 }, now)).toThrow();
    expect(() => createCharge(state, { ...input, phone: '123' }, now)).toThrow();
    expect(createCharge(state, { ...input, note: '  Sin cebolla  ' }, now, 'n1').charges[0].note).toBe('Sin cebolla');
    expect('note' in createCharge(state, { ...input, note: '   ' }, now, 'n2').charges[0]).toBe(false);
    expect(() => createCharge(state, { ...input, note: 'x'.repeat(501) }, now)).toThrow('500');
  });
  it('derives partial balance from multiple movements and preserves it after expiry', () => {
    const state = seed(); const charge = state.charges.find((item) => item.id === 'c-10052')!;
    expect(balanceAmount(charge, state.movements)).toBe(120000);
    expect(chargeStatus(charge, state.movements, now)).toBe('partial');
    expect(chargeStatus(charge, state.movements, now + 86400000)).toBe('partial');
    expect(() => cancelCharge(state, charge.id, now)).toThrow(/pagos recibidos/);
  });
  it('retains cancelled history and never cancels a paid charge', () => {
    const state = seed(); const next = cancelCharge(state, 'c-10054', now);
    expect(next.charges).toHaveLength(state.charges.length); expect(next.movements).toEqual(state.movements);
    expect(chargeStatus(next.charges[0], next.movements, now)).toBe('cancelled');
    expect(cancelCharge(next, 'c-10054', now)).toBe(next);
    expect(() => cancelCharge(state, 'c-10053', now)).toThrow();
  });
  it('filters accents and channels and uses the business timezone', () => {
    const state = seed();
    expect(filterCharges(state.charges, state.movements, { query: 'ana martinez', channel: 'whatsapp', status: 'pending', period: 'today' }, 'America/Mexico_City', now)).toHaveLength(1);
    expect(dateKey('2026-12-01T02:00:00Z', 'America/Mexico_City')).toBe('2026-11-30');
    const totals = summarizeCollections(state, 'America/Mexico_City', now);
    expect(totals.receivedCents).toBe(380000); expect(totals.expiredCount).toBe(1);
  });
  it('rejects duplicate movements, orphan payments and inconsistent line totals', () => {
    const state = seed(); expect(isPaymentsState(state)).toBe(true);
    expect(isPaymentsState({ ...state, movements: [...state.movements, state.movements[0]] })).toBe(false);
    expect(isPaymentsState({ ...state, movements: [{ ...state.movements[0], chargeId: 'missing' }] })).toBe(false);
    const broken = structuredClone(state); broken.charges[1].lines![0].quantity = 10;
    expect(isPaymentsState(broken)).toBe(false);
  });
});
describe('configuración, compartición y almacenamiento', () => {
  it('validates bank fields and preferences without claiming connection', () => {
    expect(isMerchantSettings(initialSettings)).toBe(true);
    expect(settingsError({ ...initialSettings, clabe: '123' })).toMatch(/CLABE/);
    expect(settingsError({ ...initialSettings, slug: 'MAL enlace' })).not.toBe('');
    expect(settingsError({ ...initialSettings, expiryMinutes: 1 })).not.toBe('');
  });
  it('encodes WhatsApp links and substitutes only supported variables', () => {
    expect(whatsappLink('5500000001', 'hola & adiós')).toBe('https://wa.me/525500000001?text=hola%20%26%20adi%C3%B3s');
    expect(whatsappLink('123', 'hola')).toBeNull();
    expect(composeMessage('{cliente} {monto} {enlace}', { cliente: 'Ana', monto: '$50', referencia: 'CB-1', enlace: 'https://local/pay/1' })).toBe('Ana $50 https://local/pay/1');
    expect(isSharingState({ version: 2, shares: [{ chargeId: 'a', sharedAt: new Date(now).toISOString(), method: 'operator' }] })).toBe(true);
    expect(isSharingState({ version: 2, shares: [{ chargeId: 'a', sharedAt: 'invalid', method: 'operator' }] })).toBe(false);
  });
  it('recovers invalid or unavailable storage and preserves validated values', () => {
    const storage = { getItem: () => '{broken', setItem: () => {} };
    expect(readState(storage, 'payments', seed, isPaymentsState).notice).not.toBe('');
    expect(readState(null, 'payments', seed, isPaymentsState).value).toEqual(seed());
    expect(readState({ ...storage, getItem: () => JSON.stringify(seed()) }, 'payments', seed, isPaymentsState)).toEqual({ value: seed(), notice: '' });
  });
  it('escapes CSV cells and prevents spreadsheet formula execution', () => {
    const csv = toCsv([['Cliente', 'Importe'], ['=HYPERLINK("x")', '50.25'], ['Ana, López', '1']]);
    expect(csv).toContain("'=HYPERLINK"); expect(csv).toContain('"Ana, López"'); expect(csv).toContain('""x""');
  });
});
