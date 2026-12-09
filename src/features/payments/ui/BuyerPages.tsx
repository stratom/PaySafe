import { Link, useNavigate } from 'react-router-dom';
import { useEffect, useState, type ReactNode } from 'react';
import { Store, Link2, QrCode, ExternalLink, RefreshCw } from 'lucide-react';
import { api, useResource } from '../../../platform/api';
import { Badge, EmptyState, QrImage, type Tone } from '../../../ui/primitives';
import { QrSeal } from '../../../ui/qr-seal';
import { money, formatDate } from '../../../ui/format';
import { statusLabels, type Charge, type ChargeStatus } from '../contracts';
import type { InstrumentKind, PaymentInstrumentView, PeyStatus } from './instrument-types';
import { ChargeForm } from './components';

const tones: Record<ChargeStatus, Tone> = { pending: 'amber', partial: 'purple', paid: 'green', expired: 'red', cancelled: 'neutral' };
interface PublicDetails {
  name: string;
  timeZone: string;
  charge: Pick<Charge, 'id' | 'reference' | 'customer' | 'concept' | 'amountCents' | 'expiresAt'>;
  status: ChargeStatus;
  balanceCents: number;
  receivedCents: number;
  instrument?: PaymentInstrumentView | null;
  pey?: PeyStatus;
}

export function PublicChargePage({ token }: { token: string }) {
  const resource = useResource<PublicDetails | null>(`/api/public/charges/${encodeURIComponent(token)}`, null);
  const details = resource.value;
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [localInstrument, setLocalInstrument] = useState<PaymentInstrumentView | null>(null);

  const activeInstrument = localInstrument && localInstrument.chargeId === details?.charge.id
    ? localInstrument
    : details?.instrument ?? null;
  const peyEnabled = Boolean(details?.pey?.enabled);
  const canPay = Boolean(details && peyEnabled && (details.status === 'pending' || details.status === 'partial'));

  useEffect(() => {
    if (!details || !peyEnabled) return;
    if (details.status !== 'pending' && details.status !== 'partial') return;
    const timer = window.setInterval(() => { resource.refresh(); }, 3000);
    return () => window.clearInterval(timer);
  }, [details?.status, peyEnabled, resource.refresh]);

  const requestInstrument = async (kind: InstrumentKind) => {
    setBusy(true);
    setActionError('');
    try {
      const result = await api<{ instrument: PaymentInstrumentView }>(`/api/public/charges/${encodeURIComponent(token)}/instruments`, 'POST', { kind });
      setLocalInstrument(result.instrument);
      resource.refresh();
    } catch (caught) {
      setActionError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="public-page">
      <Link className="brand" to="/account"><span>Pay</span>Safe.</Link>
      <section className="card public-card">
        {resource.loading ? <p>Cargando solicitud…</p> : resource.error || !details ? (
          <EmptyState title="Cobro no disponible">{resource.error || 'Revisa el enlace que recibiste.'}</EmptyState>
        ) : (
          <>
            <span className="business-monogram"><Store /></span>
            <h1>{details.name}</h1>
            <p>Solicitud {details.charge.reference}</p>
            <Badge tone={tones[details.status]}>{statusLabels[details.status]}</Badge>
            <strong className="public-amount">{money(details.charge.amountCents)} <small>MXN</small></strong>
            <dl className="details-list">
              <div><dt>Cliente</dt><dd>{details.charge.customer}</dd></div>
              <div><dt>Concepto</dt><dd>{details.charge.concept}</dd></div>
              <div><dt>Saldo pendiente</dt><dd>{money(details.balanceCents)}</dd></div>
              <div><dt>Vencimiento</dt><dd>{formatDate(details.charge.expiresAt, details.timeZone)}</dd></div>
            </dl>
            {peyEnabled ? (
              <div className="form-stack">
                {activeInstrument?.isTestAmount && (
                  <Badge tone="amber">Modo prueba PEY ({money(activeInstrument.chargedAmountCents)})</Badge>
                )}
                {activeInstrument?.kind === 'qr' && activeInstrument.qrString && canPay && (
                  <>
                    <QrImage value={activeInstrument.qrString} size={220} label="QR CoDi" download={`QR-CoDi-${details.charge.reference}`} />
                    {activeInstrument.verifyCode && <QrSeal reference={details.charge.reference} code={activeInstrument.verifyCode} detailed />}
                    <p className="subtle-note">Escanea este QR con la app de tu banco (CoDi). Se actualiza automáticamente al confirmar el pago.</p>
                  </>
                )}
                {activeInstrument?.kind === 'link' && activeInstrument.paymentUrl && canPay && (
                  <a className="button primary full" href={activeInstrument.paymentUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink size={16} />Pagar ahora con PEY
                  </a>
                )}
                {activeInstrument?.kind === 'push' && canPay && (
                  <p className="subtle-note">Se envió una solicitud CoDi al celular terminación •••• {activeInstrument.phoneLast4}.</p>
                )}
                {canPay && (
                  <div className="dialog-actions">
                    <button className="button primary" disabled={busy} onClick={() => void requestInstrument('qr')}>
                      <QrCode size={16} />{activeInstrument?.kind === 'qr' ? 'Actualizar QR CoDi' : 'Generar QR CoDi'}
                    </button>
                    {details.pey?.linksEnabled && (
                      <button className="button secondary" disabled={busy} onClick={() => void requestInstrument('link')}>
                        <ExternalLink size={16} />Enlace de pago
                      </button>
                    )}
                    <button className="button secondary" disabled={busy} onClick={() => resource.refresh()} aria-label="Actualizar estado">
                      <RefreshCw size={15} />
                    </button>
                  </div>
                )}
                {actionError && <div className="form-error" role="alert">{actionError}</div>}
              </div>
            ) : (
              <div className="connection-notice">
                <Link2 size={20} />
                <p>La conexión bancaria está pendiente. Este enlace permite consultar la solicitud; todavía no procesa pagos.</p>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

export function BusinessRequestPage({ slug, extra }: { slug: string; extra?: ReactNode }) {
  const resource = useResource<{ name: string; expiryMinutes: number } | null>(`/api/public/business/${encodeURIComponent(slug)}`, null);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  return (
    <div className="public-page">
      <Link className="brand" to="/account"><span>Pay</span>Safe.</Link>
      <section className="card public-card">
        {resource.loading ? <p>Cargando comercio…</p> : resource.error || !resource.value ? (
          <EmptyState title="Negocio no disponible">{resource.error || 'Revisa el enlace.'}</EmptyState>
        ) : (
          <>
            <h1>{resource.value.name}</h1>
            {extra && <>{extra}<p className="or-divider"><span>o solicita un cobro directo</span></p></>}
            <p>Completa tus datos para solicitar un cobro.</p>
            <fieldset className="plain-fieldset" disabled={busy}>
              <ChargeForm
                defaultExpiry={resource.value.expiryMinutes}
                fixedChannel="business-qr"
                onCreate={async (input) => {
                  setBusy(true);
                  try {
                    const result = await api<{ token: string }>(`/api/public/business/${encodeURIComponent(slug)}`, 'POST', input);
                    navigate(`/pay/${result.token}`);
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            </fieldset>
            <p className="subtle-note">El comercio recibirá tu solicitud. Todavía no se procesan pagos bancarios.</p>
          </>
        )}
      </section>
    </div>
  );
}
