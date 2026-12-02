import { balanceAmount, chargeStatus, dateKey, type PaymentsState } from '../../payments/contracts';
import type { PersonalCharge } from '../../payments/contracts';
export function summarizePersonalRequests(requests: PersonalCharge[], now = Date.now()) {
  return {
    pending: requests.filter((item) => ['pending', 'partial'].includes(item.status) && Date.parse(item.charge.expiresAt) > now).length,
    balanceCents: requests.filter((item) => item.status !== 'cancelled').reduce((sum, item) => sum + item.balanceCents, 0),
    withPayments: requests.filter((item) => ['paid', 'partial'].includes(item.status)).length,
    expired: requests.filter((item) => item.balanceCents > 0 && item.status !== 'cancelled' && Date.parse(item.charge.expiresAt) <= now).length,
  };
}
export function summarizeCollections(state: PaymentsState, timeZone: string, now = Date.now()) {
  const today = state.movements.filter((movement) => dateKey(movement.receivedAt, timeZone) === dateKey(now, timeZone));
  const active = state.charges.filter((charge) => Date.parse(charge.expiresAt) > now && ['pending', 'partial'].includes(chargeStatus(charge, state.movements, now)));
  return { receivedCents: today.reduce((sum, movement) => sum + movement.amountCents, 0), receivedCount: today.length, outstandingCents: state.charges.filter((charge) => !charge.cancelledAt).reduce((sum, charge) => sum + balanceAmount(charge, state.movements), 0), activeCount: active.length, expiredCount: state.charges.filter((charge) => chargeStatus(charge, state.movements, now) === 'expired').length };
}
