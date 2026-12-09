export type ChargeChannel = 'counter' | 'whatsapp' | 'business-qr' | 'chat';
export type ChargeStatus = 'pending' | 'partial' | 'paid' | 'expired' | 'cancelled';
export interface ChargeLine { description: string; quantity: number; unitPriceCents: number }
export interface Charge {
  id: string; reference: string; customer: string; phone: string; concept: string;
  amountCents: number; channel: ChargeChannel; createdAt: string; expiresAt: string;
  cancelledAt?: string; lines?: ChargeLine[]; note?: string; publicToken?: string;
}
export interface ReceivedPayment { id: string; chargeId: string; amountCents: number; receivedAt: string; providerReference: string; method: 'CoDi QR' | 'CoDi Push' | 'Enlace de pago' }
export interface PaymentsState { version: 2; charges: Charge[]; movements: ReceivedPayment[]; selectedId: string | null }
export interface PersonalCharge { merchantId: string; merchantName: string; timeZone: string; charge: Charge; status: ChargeStatus; balanceCents: number }
export interface PersonalMovement { merchantId: string; merchantName: string; timeZone: string; charge: Charge; movement: ReceivedPayment }
export interface NewChargeInput { customer: string; phone: string; concept: string; note?: string; amountCents: number; channel: ChargeChannel; expiresInMinutes: number; guardianToken?: string }
export const channelLabels: Record<ChargeChannel, string> = { counter: 'Mostrador', whatsapp: 'WhatsApp', 'business-qr': 'QR del negocio', chat: 'Chat WhatsApp' };
export const statusLabels: Record<ChargeStatus, string> = { pending: 'Pendiente', partial: 'Parcial', paid: 'Pagado', expired: 'Vencido', cancelled: 'Cancelado' };
export const paidAmount = (charge: Charge, movements: ReceivedPayment[]) => movements.filter((movement) => movement.chargeId === charge.id).reduce((sum, movement) => sum + movement.amountCents, 0);
export const balanceAmount = (charge: Charge, movements: ReceivedPayment[]) => Math.max(0, charge.amountCents - paidAmount(charge, movements));
export function chargeStatus(charge: Charge, movements: ReceivedPayment[], now = Date.now()): ChargeStatus {
  const received = paidAmount(charge, movements);
  if (received >= charge.amountCents) return 'paid';
  if (received > 0) return 'partial';
  if (charge.cancelledAt) return 'cancelled';
  return Date.parse(charge.expiresAt) <= now ? 'expired' : 'pending';
}
export function parseAmount(text: string): number | null {
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(text.trim())) return null;
  const [whole, fraction = ''] = text.trim().split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return cents > 0 && Number.isSafeInteger(cents) ? cents : null;
}
export function createCharge(state: PaymentsState, input: NewChargeInput, now = Date.now(), id = crypto.randomUUID()): PaymentsState {
  if (typeof input.customer !== 'string' || !input.customer.trim() || input.customer.length > 80 || typeof input.concept !== 'string' || !input.concept.trim() || input.concept.length > 160 || !Number.isSafeInteger(input.amountCents) || input.amountCents <= 0 || input.amountCents > 999999999 || !Number.isInteger(input.expiresInMinutes) || input.expiresInMinutes < 6 || input.expiresInMinutes > 10080 || !Object.hasOwn(channelLabels, input.channel) || typeof input.phone !== 'string' || (input.phone && !/^\+?\d{10,15}$/.test(input.phone))) throw new Error('Revisa el cliente, concepto, importe, teléfono y vigencia.');
  if (input.note !== undefined && (typeof input.note !== 'string' || input.note.length > 500)) throw new Error('La nota admite hasta 500 caracteres.');
  const note = typeof input.note === 'string' ? input.note.trim() : '';
  const next = Math.max(10054, ...state.charges.map((charge) => Number(charge.reference.replace(/\D/g, '')) || 0)) + 1;
  const charge: Charge = { id, reference: `CB-${next}`, customer: input.customer.trim(), phone: input.phone, concept: input.concept.trim(), amountCents: input.amountCents, channel: input.channel, createdAt: new Date(now).toISOString(), expiresAt: new Date(now + input.expiresInMinutes * 60000).toISOString(), ...(note ? { note } : {}) };
  return { ...state, charges: [charge, ...state.charges], selectedId: id };
}
export function cancelCharge(state: PaymentsState, id: string, now = Date.now()): PaymentsState {
  const charge = state.charges.find((item) => item.id === id);
  if (!charge) throw new Error('No se encontró el cobro.');
  if (paidAmount(charge, state.movements) > 0) throw new Error('Este cobro tiene pagos recibidos y no se puede cancelar.');
  if (charge.cancelledAt) return state;
  return { ...state, charges: state.charges.map((item) => item.id === id ? { ...item, cancelledAt: new Date(now).toISOString() } : item) };
}
export function dateKey(value: string | number, timeZone = 'America/Mexico_City'): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(value));
  return ['year', 'month', 'day'].map((name) => parts.find((part) => part.type === name)?.value).join('-');
}
export function inPeriod(value: string, period: string, timeZone: string, now = Date.now()) {
  if (period === 'today') return dateKey(value, timeZone) === dateKey(now, timeZone);
  if (period === '7' || period === '30') return Date.parse(value) >= now - Number(period) * 86400000 && Date.parse(value) <= now;
  return true;
}
export function filterCharges(charges: Charge[], movements: ReceivedPayment[], filters: { query: string; channel: string; status: string; period: string }, timeZone: string, now = Date.now()) {
  const normalize = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const query = normalize(filters.query.trim());
  return charges.filter((charge) => normalize(`${charge.reference} ${charge.customer} ${charge.concept}`).includes(query) && (filters.channel === 'all' || charge.channel === filters.channel) && (filters.status === 'all' || chargeStatus(charge, movements, now) === filters.status) && inPeriod(charge.createdAt, filters.period, timeZone, now));
}
export function isPaymentsState(value: unknown): value is PaymentsState {
  if (!value || typeof value !== 'object') return false;
  const state = value as PaymentsState;
  if (state.version !== 2 || !Array.isArray(state.charges) || !Array.isArray(state.movements)) return false;
  const validDate = (text: unknown) => typeof text === 'string' && Number.isFinite(Date.parse(text));
  const chargeIds = new Set<string>(); const references = new Set<string>();
  for (const charge of state.charges) {
    if (!charge || typeof charge.id !== 'string' || !charge.id || chargeIds.has(charge.id) || typeof charge.reference !== 'string' || references.has(charge.reference) || typeof charge.customer !== 'string' || typeof charge.phone !== 'string' || typeof charge.concept !== 'string' || !(charge.channel in channelLabels) || !Number.isSafeInteger(charge.amountCents) || charge.amountCents <= 0 || !validDate(charge.createdAt) || !validDate(charge.expiresAt) || (charge.cancelledAt !== undefined && !validDate(charge.cancelledAt)) || (charge.note !== undefined && typeof charge.note !== 'string')) return false;
    if (charge.lines !== undefined && (!Array.isArray(charge.lines) || charge.lines.some((line) => !line || typeof line.description !== 'string' || !Number.isSafeInteger(line.quantity) || line.quantity <= 0 || !Number.isSafeInteger(line.unitPriceCents) || line.unitPriceCents <= 0) || charge.lines.reduce((sum, line) => sum + line.quantity * line.unitPriceCents, 0) !== charge.amountCents)) return false;
    chargeIds.add(charge.id); references.add(charge.reference);
  }
  const paymentIds = new Set<string>(); const providerIds = new Set<string>();
  for (const movement of state.movements) {
    if (!movement || typeof movement.id !== 'string' || paymentIds.has(movement.id) || !chargeIds.has(movement.chargeId) || !Number.isSafeInteger(movement.amountCents) || movement.amountCents <= 0 || !validDate(movement.receivedAt) || typeof movement.providerReference !== 'string' || providerIds.has(movement.providerReference) || !['CoDi QR', 'CoDi Push', 'Enlace de pago'].includes(movement.method)) return false;
    paymentIds.add(movement.id); providerIds.add(movement.providerReference);
  }
  return (state.selectedId === null || chargeIds.has(state.selectedId)) && !state.charges.some((charge) => charge.cancelledAt && paidAmount(charge, state.movements) > 0);
}
