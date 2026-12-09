import { useEffect, useRef, useState } from 'react';
import { QrCode, Smartphone, Link2, Copy, ExternalLink, RefreshCw, CheckCircle2, Send } from 'lucide-react';
import { Badge, QrImage } from '../../../ui/primitives';
import { QrSeal } from '../../../ui/qr-seal';
import { money } from '../../../ui/format';
import { balanceAmount, chargeStatus, type Charge, type ReceivedPayment } from '../contracts';
import type { InstrumentKind, PaymentInstrumentView, PeyStatus } from './instrument-types';

const methods: { kind: InstrumentKind; label: string; icon: typeof QrCode }[] = [
  { kind: 'qr', label: 'QR CoDi', icon: QrCode },
  { kind: 'push', label: 'A su celular', icon: Smartphone },
  { kind: 'link', label: 'Link de pago', icon: Link2 },
];

interface CollectPanelProps {
  charge: Charge;
  movements: ReceivedPayment[];
  now: number;
  instruments: PaymentInstrumentView[];
  pey: PeyStatus;
  initialKind: InstrumentKind;
  onIssue: (kind: InstrumentKind, phone?: string) => Promise<unknown>;
  onReconcile: () => Promise<{ matched: number }>;
  onRefresh: () => void;
  onCopy: (value: string) => void;
}

/** Cobro bancario de un cargo: emite QR CoDi, CoDi Push o Link PEY sobre el mismo cobro y espera la confirmación. */
export function CollectPanel({ charge, movements, now, instruments, pey, initialKind, onIssue, onReconcile, onRefresh, onCopy }: CollectPanelProps) {
  const [kind, setKind] = useState<InstrumentKind>(initialKind);
  const [phone, setPhone] = useState(charge.phone ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const started = useRef(false);
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;

  const status = chargeStatus(charge, movements, now);
  const payable = status === 'pending' || status === 'partial';
  const balance = balanceAmount(charge, movements);
  const active = instruments
    .filter((item) => item.chargeId === charge.id && item.kind === kind && item.status === 'pending' && item.expiresAt > now)
    .sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;

  const issue = async (target: InstrumentKind) => {
    setBusy(true); setError(''); setNotice('');
    try {
      await onIssue(target, target === 'push' ? phone.trim() : undefined);
    } catch (caught) {
      setError((caught as Error).message);
    } finally { setBusy(false); }
  };

  const reconcile = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await onReconcile();
      setNotice(result.matched > 0 ? 'Pago encontrado en PEY y registrado.' : 'PEY todavía no reporta pagos para este cobro.');
    } catch (caught) {
      setError((caught as Error).message);
    } finally { setBusy(false); }
  };

  // Al abrir: QR y Link se generan solos; el Push espera a que confirmes el celular.
  useEffect(() => {
    if (started.current || !pey.enabled || !payable) return;
    started.current = true;
    if (initialKind === 'qr' || (initialKind === 'link' && pey.linksEnabled)) void issue(initialKind);
  }, []);

  // Mientras el cobro siga abierto, consulta el estado para mostrar el pago en cuanto llegue.
  useEffect(() => {
    if (!pey.enabled || !payable) return;
    const timer = window.setInterval(() => refresh.current(), 3000);
    return () => window.clearInterval(timer);
  }, [pey.enabled, payable]);

  if (!pey.enabled) {
    return <div className="collect-panel"><div className="connection-notice"><Link2 size={20} /><p>El cobro bancario CoDi está desactivado. Configura <strong>PEY_API_KEY</strong> en el servidor y reinícialo para cobrar con QR, al celular o con link.</p></div></div>;
  }

  if (status === 'paid') {
    return <div className="collect-panel collect-paid"><CheckCircle2 size={44} /><h3>Pago recibido</h3><p>{charge.reference} · {charge.customer}</p><strong className="collect-amount">{money(charge.amountCents)} <small>MXN</small></strong></div>;
  }

  if (!payable) {
    return <div className="collect-panel"><p className="muted">Este cobro ya no admite pagos ({status === 'cancelled' ? 'cancelado' : 'vencido'}).</p></div>;
  }

  return <div className="collect-panel">
    <div className="collect-summary"><span>{charge.customer}</span><strong className="collect-amount">{money(balance)} <small>MXN</small></strong>{status === 'partial' && <small className="muted">Saldo pendiente de {money(charge.amountCents)}</small>}</div>
    {pey.testAmountCents !== null && <Badge tone="amber">Modo prueba PEY: se cobrarán {money(pey.testAmountCents)}</Badge>}
    <div className="collect-tabs" role="tablist" aria-label="Método de cobro">
      {methods.map(({ kind: option, label, icon: Icon }) => <button key={option} role="tab" aria-selected={kind === option} disabled={busy || (option === 'link' && !pey.linksEnabled)} title={option === 'link' && !pey.linksEnabled ? 'Requiere APP_ORIGIN con HTTPS' : undefined} onClick={() => { setKind(option); setError(''); setNotice(''); }}><Icon size={15} />{label}</button>)}
    </div>

    {kind === 'qr' && <div className="collect-body">
      {active?.qrString ? <><QrImage value={active.qrString} size={230} label="QR CoDi" download={`QR-CoDi-${charge.reference}`} />{active.verifyCode && <QrSeal reference={charge.reference} code={active.verifyCode} />}<p className="subtle-note">El cliente escanea este QR con la app de su banco. Esta ventana se actualiza sola cuando se confirma el pago.</p></>
        : <p className="muted">{busy ? 'Generando QR CoDi…' : 'Genera un QR CoDi para que el cliente lo escanee.'}</p>}
      <button className={`button ${active ? 'secondary' : 'primary'} full`} disabled={busy} onClick={() => void issue('qr')}><QrCode size={16} />{active ? 'Generar QR nuevo' : 'Generar QR CoDi'}</button>
    </div>}

    {kind === 'push' && <div className="collect-body">
      {active && <p className="collect-sent"><Send size={15} />Solicitud enviada al celular •••• {active.phoneLast4}. El cliente debe aceptarla en la app de su banco.</p>}
      <label className="full">Celular del cliente (10 dígitos, con CoDi)<input inputMode="tel" maxLength={16} value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="5512345678" /></label>
      <button className={`button ${active ? 'secondary' : 'primary'} full`} disabled={busy || phone.replace(/\D/g, '').length < 10} onClick={() => void issue('push')}><Smartphone size={16} />{active ? 'Reenviar al celular' : 'Enviar cobro al celular'}</button>
    </div>}

    {kind === 'link' && <div className="collect-body">
      {active?.paymentUrl ? <><label className="full">Link de pago PEY<input readOnly value={active.paymentUrl} onFocus={(event) => event.target.select()} /></label>
        <div className="secondary-row"><button className="button secondary" onClick={() => onCopy(active.paymentUrl!)}><Copy size={15} />Copiar link</button><a className="button secondary" href={active.paymentUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} />Abrir</a></div></>
        : <p className="muted">{busy ? 'Generando link de pago…' : 'Genera un link para que el cliente pague con tarjeta o transferencia.'}</p>}
      <button className={`button ${active ? 'secondary' : 'primary'} full`} disabled={busy} onClick={() => void issue('link')}><Link2 size={16} />{active ? 'Generar link nuevo' : 'Generar link de pago'}</button>
    </div>}

    {error && <div className="form-error" role="alert">{error}</div>}
    {notice && <p className="subtle-note" role="status">{notice}</p>}
    <button className="button-plain collect-reconcile" disabled={busy} onClick={() => void reconcile()}><RefreshCw size={14} />¿El cliente ya pagó? Consultar a PEY</button>
  </div>;
}
