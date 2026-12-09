import { chargeStatus, balanceAmount, dateKey, inPeriod, type PaymentsState, type PersonalCharge, type PersonalMovement, type ChargeChannel, type ChargeStatus } from '../../payments/contracts';
export interface AnalyticsRequest { id: string; reference: string; counterparty: string; concept: string; amountCents: number; balanceCents: number; channel: ChargeChannel; status: ChargeStatus; createdAt: string }
export interface AnalyticsPayment { id: string; chargeId: string; amountCents: number; receivedAt: string }
export interface AnalyticsInput { requests: AnalyticsRequest[]; movements: AnalyticsPayment[] }
export function merchantAnalytics(state: PaymentsState): AnalyticsInput {
  return { requests: state.charges.map((charge) => ({ ...charge, counterparty: charge.customer, status: chargeStatus(charge, state.movements), balanceCents: balanceAmount(charge, state.movements) })), movements: state.movements };
}
export function personalAnalytics(requests: PersonalCharge[], movements: PersonalMovement[]): AnalyticsInput {
  return { requests: requests.map((item) => ({ ...item.charge, counterparty: item.merchantName, status: item.status, balanceCents: item.balanceCents })), movements: movements.map((item) => item.movement) };
}
export function analyze(input: AnalyticsInput, period: string, channel: string, timeZone: string, now = Date.now()) {
  const scope = input.requests.filter((item) => channel === 'all' || item.channel === channel);
  const byId = new Map(scope.map((item) => [item.id, item]));
  const requests = scope.filter((item) => inPeriod(item.createdAt, period, timeZone, now));
  const movements = input.movements.filter((item) => byId.has(item.chargeId) && inPeriod(item.receivedAt, period, timeZone, now));
  const receivedCents = movements.reduce((sum, item) => sum + item.amountCents, 0);
  const days = [...new Set(movements.map((item) => dateKey(item.receivedAt, timeZone)))].sort();
  const monthly = days.length > 31 || (days.length > 1 && Date.parse(days.at(-1)!) - Date.parse(days[0]) > 31 * 86400000);
  const timeline = new Map<string, number>();
  for (const movement of movements) { const day = dateKey(movement.receivedAt, timeZone); const key = monthly ? day.slice(0, 7) : day; timeline.set(key, (timeline.get(key) ?? 0) + movement.amountCents); }
  const counterparties = new Map<string, { name: string; amountCents: number; movements: number }>();
  for (const movement of movements) { const name = byId.get(movement.chargeId)!.counterparty; const current = counterparties.get(name) ?? { name, amountCents: 0, movements: 0 }; current.amountCents += movement.amountCents; current.movements++; counterparties.set(name, current); }
  const channels = (['counter', 'whatsapp', 'business-qr', 'chat'] as const).map((id) => ({ id, amountCents: movements.filter((movement) => byId.get(movement.chargeId)!.channel === id).reduce((sum, movement) => sum + movement.amountCents, 0) }));
  const statuses = (['pending', 'partial', 'paid', 'expired', 'cancelled'] as const).map((id) => ({ id, count: requests.filter((item) => item.status === id).length }));
  return { requests, movements, receivedCents, averageCents: movements.length ? Math.round(receivedCents / movements.length) : 0, requestedCents: requests.filter((item) => item.status !== 'cancelled').reduce((sum, item) => sum + item.amountCents, 0), outstandingCents: requests.filter((item) => item.status !== 'cancelled').reduce((sum, item) => sum + item.balanceCents, 0), paidRequests: requests.filter((item) => item.status === 'paid').length, channels, statuses, timeline: [...timeline].sort(([a], [b]) => a.localeCompare(b)).map(([date, amountCents]) => ({ date, amountCents })), monthly, counterparties: [...counterparties.values()].sort((a, b) => b.amountCents - a.amountCents), byId };
}
