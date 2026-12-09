import { useEffect, useState } from 'react';
import { ShoppingBag, X } from 'lucide-react';
import { api } from '../platform/api';
import { ChargeCard, ChargeForm, type InstrumentKind, type PaymentInstrumentView, type PeyStatus } from '../features/payments/ui';
import type { Charge, NewChargeInput, PaymentsState } from '../features/payments/contracts';
import { orderConcept } from '../features/orders/contracts';
import type { ChatChargePanelContext } from '../features/orders/ui';
import { Badge } from '../ui/primitives';

interface Props {
  context: ChatChargePanelContext; merchantId: string; state: PaymentsState; instruments: PaymentInstrumentView[]; pey: PeyStatus;
  businessName: string; timeZone: string; defaultExpiry: number; now: number; mayCancel: boolean; refreshPayments: () => void;
  onShare: (charge: Charge) => void; onQr: (charge: Charge) => void; onCancel: (charge: Charge) => void; onCopy: (charge: Charge) => void; onCollect: (charge: Charge, kind: InstrumentKind) => void;
}

/**
 * Panel del vendedor junto al chat: es la misma tarjeta de cobro de Cobros (ChargeCard) para el último cobro del chat,
 * y el mismo formulario «Nuevo cobro» (ChargeForm) para cobrar el pedido pendiente o enviar un cobro directo al chat.
 */
export function ChatChargePanel({ context, merchantId, state, instruments, pey, businessName, timeZone, defaultExpiry, now, mayCancel, refreshPayments, onShare, onQr, onCancel, onCopy, onCollect }: Props) {
  const [creating, setCreating] = useState(false); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const { pendingOrder, latestCharge, conversationId, buyerName } = context;
  const charge = latestCharge ? state.charges.find((item) => item.id === latestCharge.id) : undefined;
  // El estado de payments se recarga cuando el chat trae un cobro nuevo o un cambio de estado (pago, vencimiento).
  useEffect(() => { if (latestCharge) refreshPayments(); }, [latestCharge?.id, latestCharge?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setCreating(false); }, [conversationId]);

  const base = `/api/merchants/${merchantId}`;
  const send = async (input: NewChargeInput) => {
    const payload = { amountCents: input.amountCents, customer: input.customer, concept: input.concept, phone: input.phone, expiresInMinutes: input.expiresInMinutes, ...(input.note ? { note: input.note } : {}), ...(input.guardianToken ? { guardianToken: input.guardianToken } : {}) };
    await api(pendingOrder ? `${base}/orders/${pendingOrder.id}/approve` : `${base}/conversations/${conversationId}/charges`, 'POST', payload);
    setCreating(false); refreshPayments(); context.refresh();
  };
  const reject = async () => {
    if (!pendingOrder) return; setBusy(true); setError('');
    try { await api(`${base}/orders/${pendingOrder.id}/reject`, 'POST', { reason: 'Por ahora no es posible atender este pedido.' }); context.refresh(); }
    catch (caught) { setError((caught as Error).message); } finally { setBusy(false); }
  };

  if (pendingOrder || creating || !charge) {
    return <section className="card chat-new-charge" aria-label="Nuevo cobro">
      <header className="card-header"><h2>Nuevo cobro</h2>{pendingOrder ? <Badge tone="amber">Pedido por atender</Badge> : creating && charge ? <button className="button-plain" onClick={() => setCreating(false)}><X size={14} />Volver a la tarjeta</button> : <Badge tone="neutral">Se envía al chat</Badge>}</header>
      <div className="chat-new-charge-body">
        {pendingOrder && <p className="chat-panel-order"><ShoppingBag size={13} /><span>{pendingOrder.description}</span></p>}
        <ChargeForm key={`${conversationId}:${buyerName}:${pendingOrder?.id ?? 'direct'}`} defaultExpiry={defaultExpiry} fixedChannel="chat" defaults={{ customer: buyerName, concept: pendingOrder ? orderConcept(pendingOrder.description) : '' }} onCreate={send} />
        {pendingOrder && <button className="button-plain danger-text chat-reject" disabled={busy} onClick={() => void reject()}>Rechazar pedido</button>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
    </section>;
  }

  const qr = instruments.filter((item) => item.chargeId === charge.id && item.kind === 'qr' && item.status === 'pending' && item.qrString && item.expiresAt > now).sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
  return <ChargeCard key={charge.id} charge={charge} movements={state.movements} businessName={businessName} timeZone={timeZone} now={now} mayCancel={mayCancel}
    onCreate={() => setCreating(true)} onShare={() => onShare(charge)} onQr={() => onQr(charge)} onCancel={() => onCancel(charge)} onCopy={() => onCopy(charge)}
    onCollect={(kind) => onCollect(charge, kind)} pey={pey}
    codiQr={qr ? { qrString: qr.qrString!, isTestAmount: qr.isTestAmount, chargedAmountCents: qr.chargedAmountCents, verifyCode: qr.verifyCode } : null} />;
}
