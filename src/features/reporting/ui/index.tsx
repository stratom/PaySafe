import { Wallet, Clock3, CircleDollarSign, CalendarClock } from 'lucide-react';
export { MerchantAnalyticsPage, PersonalAnalyticsPage } from './AnalyticsPage';
import { MetricGrid } from '../../../ui/metrics';
import { money } from '../../../ui/format';
import { summarizeCollections, summarizePersonalRequests } from '../contracts';
import type { PersonalCharge } from '../../payments/contracts';
export function PersonalMetrics({ requests }: { requests: PersonalCharge[] }) {
  const data = summarizePersonalRequests(requests);
  return <MetricGrid items={[
    { label: 'Solicitudes pendientes', value: data.pending, detail: 'Vigentes con saldo por cubrir', Icon: Clock3, tone: 'amber' },
    { label: 'Saldo pendiente', value: money(data.balanceCents), detail: 'Incluye solicitudes vencidas', Icon: Wallet, tone: 'pink' },
    { label: 'Con pagos registrados', value: data.withPayments, detail: 'Solicitudes con abonos o saldo cubierto', Icon: CircleDollarSign, tone: 'green' },
    { label: 'Solicitudes vencidas', value: data.expired, detail: 'Con saldo pendiente fuera de vigencia', Icon: CalendarClock, tone: 'purple' },
  ]} />;
}
import type { PaymentsState } from '../../payments/contracts';
export function CollectionMetrics({ state, timeZone, now }: { state: PaymentsState; timeZone: string; now: number }) {
  const data = summarizeCollections(state, timeZone, now);
  return <MetricGrid items={[
    { label: 'Recibido hoy', value: money(data.receivedCents), detail: `${data.receivedCount} movimientos registrados`, Icon: Wallet, tone: 'green' },
    { label: 'Saldo pendiente', value: money(data.outstandingCents), detail: 'Incluye saldos de solicitudes vencidas', Icon: Clock3, tone: 'amber' },
    { label: 'Cobros activos', value: data.activeCount, detail: 'Pendientes y pagos parciales', Icon: CircleDollarSign, tone: 'pink' },
    { label: 'Cobros vencidos', value: data.expiredCount, detail: 'Solicitudes fuera de vigencia sin pagos', Icon: CalendarClock, tone: 'purple' },
  ]} compact />;
}
