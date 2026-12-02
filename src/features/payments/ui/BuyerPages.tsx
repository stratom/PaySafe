import { Link, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { Store, Link2 } from 'lucide-react';
import { api, useResource } from '../../../platform/api';
import { Badge, EmptyState, type Tone } from '../../../ui/primitives';
import { money, formatDate } from '../../../ui/format';
import { statusLabels, type Charge, type ChargeStatus } from '../contracts';
import { ChargeForm } from './components';
const tones: Record<ChargeStatus, Tone> = { pending: 'amber', partial: 'purple', paid: 'green', expired: 'red', cancelled: 'neutral' };
interface PublicDetails { name: string; timeZone: string; charge: Pick<Charge, 'id' | 'reference' | 'customer' | 'concept' | 'amountCents' | 'expiresAt'>; status: ChargeStatus; balanceCents: number; receivedCents: number }
export function PublicChargePage({ token }: { token: string }) {
  const resource = useResource<PublicDetails | null>(`/api/public/charges/${encodeURIComponent(token)}`, null); const details = resource.value;
  return <div className="public-page"><Link className="brand" to="/account"><span>Pay</span>Safe.</Link><section className="card public-card">{resource.loading ? <p>Cargando solicitud…</p> : resource.error || !details ? <EmptyState title="Cobro no disponible">{resource.error || 'Revisa el enlace que recibiste.'}</EmptyState> : <><span className="business-monogram"><Store /></span><h1>{details.name}</h1><p>Solicitud {details.charge.reference}</p><Badge tone={tones[details.status]}>{statusLabels[details.status]}</Badge><strong className="public-amount">{money(details.charge.amountCents)} <small>MXN</small></strong><dl className="details-list"><div><dt>Cliente</dt><dd>{details.charge.customer}</dd></div><div><dt>Concepto</dt><dd>{details.charge.concept}</dd></div><div><dt>Saldo pendiente</dt><dd>{money(details.balanceCents)}</dd></div><div><dt>Vencimiento</dt><dd>{formatDate(details.charge.expiresAt, details.timeZone)}</dd></div></dl><div className="connection-notice"><Link2 size={20} /><p>La conexión bancaria está pendiente. Este enlace permite consultar la solicitud; todavía no procesa pagos.</p></div></>}</section></div>;
}
export function BusinessRequestPage({ slug }: { slug: string }) {
  const resource = useResource<{ name: string; expiryMinutes: number } | null>(`/api/public/business/${encodeURIComponent(slug)}`, null); const navigate = useNavigate(); const [busy, setBusy] = useState(false);
  return <div className="public-page"><Link className="brand" to="/account"><span>Pay</span>Safe.</Link><section className="card public-card">{resource.loading ? <p>Cargando comercio…</p> : resource.error || !resource.value ? <EmptyState title="Negocio no disponible">{resource.error || 'Revisa el enlace.'}</EmptyState> : <><h1>{resource.value.name}</h1><p>Completa tus datos para solicitar un cobro.</p><fieldset className="plain-fieldset" disabled={busy}><ChargeForm defaultExpiry={resource.value.expiryMinutes} fixedChannel="business-qr" onCreate={async (input) => { setBusy(true); try { const result = await api<{ token: string }>(`/api/public/business/${encodeURIComponent(slug)}`, 'POST', input); navigate(`/pay/${result.token}`); } finally { setBusy(false); } }} /></fieldset><p className="subtle-note">El comercio recibirá tu solicitud. Todavía no se procesan pagos bancarios.</p></>}</section></div>;
}
