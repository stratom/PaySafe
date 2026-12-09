import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ShieldCheck, ShieldAlert, Search, RefreshCw, ScanLine, Settings2, ListChecks, History, ArrowUpRight, Link2, Check, LockKeyhole, ShieldX, KeyRound, ClipboardPaste, Clock3, ImageUp, QrCode, Atom } from 'lucide-react';
import { api, useResource } from '../../../platform/api';
import { readQrFromImage, MAX_QR_IMAGE_BYTES } from './qr-image';
import { Badge, Dialog, EmptyState } from '../../../ui/primitives';
import { MetricGrid } from '../../../ui/metrics';
import { money, formatDate } from '../../../ui/format';
import { isCodiPayload, type GuardianDashboard, type GuardianAlert, type GuardianRules, type LinkAssessment, type QrVerification } from '../contracts';

export function GuardianPage({ merchantId, configure = false, timeZone = 'America/Mexico_City', onOpenCharge }: { merchantId?: string; configure?: boolean; timeZone?: string; onOpenCharge: (id: string) => void }) {
  const base = merchantId ? `/api/merchants/${merchantId}/guardian` : '/api/account/guardian';
  const resource = useResource<GuardianDashboard>(base, { rules: null, alerts: [], audit: [], totalChecked: 0 });
  const [tab, setTab] = useState('overview'); const [filter, setFilter] = useState('all'); const [query, setQuery] = useState('');
  const [review, setReview] = useState<GuardianAlert | null>(null); const [error, setError] = useState(''); const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  const data = resource.value;
  const alerts = data.alerts.filter((alert) => (filter === 'all' || alert.status === filter) && `${alert.reference} ${alert.customer} ${alert.merchantName ?? ''}`.toLowerCase().includes(query.toLowerCase().trim()));
  const tabs = [{ id: 'overview', label: 'Resumen', Icon: ShieldCheck }, { id: 'alerts', label: 'Observaciones', Icon: ListChecks }, ...(configure && merchantId ? [{ id: 'rules', label: 'Reglas', Icon: Settings2 }, { id: 'audit', label: 'Auditoría', Icon: History }] : [])];
  return <><h1 className="sr-only">Guardián.</h1>
    <MetricGrid compact items={[{ label: 'Analizadas', value: data.totalChecked, detail: 'Solicitudes comprobadas con reglas locales', Icon: ShieldCheck, tone: 'pink' }, { label: 'Abiertas', value: data.alerts.filter((item) => item.status === 'open').length, detail: 'Observaciones que requieren atención o revisión', Icon: ShieldAlert, tone: 'amber' }, { label: 'Revisadas', value: data.alerts.filter((item) => item.status === 'reviewed').length, detail: 'Observaciones con revisión registrada', Icon: Check, tone: 'green' }, { label: merchantId ? 'Reglas' : 'Alcance', value: merchantId ? `v${data.rules?.version ?? 1}` : 'Personal', detail: merchantId ? 'Versión vigente de las reglas del comercio' : 'Solo tus solicitudes; sin datos de otros clientes', Icon: LockKeyhole, tone: 'purple' }]} />
    <div className="guardian-toolbar"><div className="capability-tabs" aria-label="Secciones de Guardián">{tabs.map(({ id, label, Icon }) => <button key={id} aria-pressed={tab === id} onClick={() => { setTab(id); setError(''); setMessage(''); }}><Icon size={16} />{label}{id === 'alerts' && <span className="counter">{data.alerts.length}</span>}</button>)}</div><button className="button-plain guardian-refresh" onClick={resource.reload} aria-label="Actualizar Guardián" title="Actualizar"><RefreshCw size={15} />Actualizar</button></div>
    {resource.error && <div className="form-error settings-message" role="alert">{resource.error}</div>}{error && <div className="form-error settings-message" role="alert">{error}</div>}{message && <div className="inline-success settings-message" role="status">{message}</div>}
    {resource.loading ? <div className="service-state" role="status">Cargando Guardián…</div> : !resource.error && <>
      {tab === 'overview' && <div className="guardian-overview"><section className="guardian-hero"><ShieldCheck className="guardian-watermark" size={200} /><span className="guardian-hero-label"><ShieldCheck size={16} />Guardián</span><h2>¿Es fraude?<br />Compruébalo antes de pagar.</h2><p>Sube el QR, escribe el código del sello o pega el enlace: te decimos si lo emitió PaySafe, de qué comercio es y si sigue vigente.</p><div className="guardian-check-list"><span><QrCode size={15} />QR CoDi con huella y código único por cobro</span><span><Link2 size={15} />Enlaces de cobro: destino, vigencia y estado</span><span><Settings2 size={15} />Reglas que frenan importes y frecuencias inusuales</span><span><LockKeyhole size={15} />Un cobro solo se marca pagado con aviso firmado de PEY (HMAC)</span><span><Atom size={15} />Huellas y firmas SHA-256, resistentes a ataques cuánticos</span></div><p className="guardian-limits">Guardián no verifica la titularidad bancaria ni garantiza ausencia de fraude: confirma lo que consta en PaySafe.</p></section><section className="card guardian-qr-card"><header className="guardian-qr-head"><span className="section-icon tone-pink"><ScanLine size={23} /></span><div><h2>Verificar antes de pagar</h2><p>Imagen o código del QR, su contenido o un enlace de cobro.</p></div></header><QrVerifier withLink /></section></div>}
      {(tab === 'alerts' || tab === 'overview') && <section className="card guardian-alerts"><header className="panel-heading"><div><h2>{tab === 'overview' ? 'Observaciones recientes' : 'Observaciones de solicitudes'} <span className="counter">{data.alerts.length}</span></h2><p>Una observación no cambia pagos, saldos ni el historial financiero.</p></div>{tab === 'overview' && <button className="button-plain" onClick={() => setTab('alerts')}>Ver todas<ArrowUpRight size={14} /></button>}</header>{tab === 'alerts' && <div className="filter-row"><label className="search-field"><Search size={16} /><input aria-label="Buscar observación" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Referencia, cliente o comercio" /></label><select aria-label="Estado de observación" value={filter} onChange={(event) => setFilter(event.target.value)}><option value="all">Todas</option><option value="open">Abiertas</option><option value="reviewed">Revisadas</option></select></div>}{alerts.length ? <div className="guardian-alert-list">{(tab === 'overview' ? alerts.slice(0, 4) : alerts).map((alert) => <article className="guardian-alert-row" key={`${alert.merchantId ?? merchantId}-${alert.id}`}><span className={`section-icon ${alert.reasons.some((reason) => reason.severity !== 'info') ? 'tone-amber' : 'tone-purple'}`}><ShieldAlert size={20} /></span><div><h3>{alert.reference} · {alert.merchantName ?? alert.customer}</h3>{alert.reasons.map((reason) => <p key={reason.code}>{reason.message}</p>)}<small>{money(alert.amountCents)} MXN · reglas v{alert.ruleVersion}{alert.reviewedAt ? ` · revisada ${formatDate(alert.reviewedAt, timeZone)}` : ''}</small></div><div className="guardian-alert-actions"><Badge tone={alert.status === 'reviewed' ? 'green' : 'amber'}>{alert.status === 'reviewed' ? 'Revisada' : 'Abierta'}</Badge><button className="button-plain" onClick={() => onOpenCharge(alert.chargeId)}>Ver solicitud<ArrowUpRight size={13} /></button>{configure && merchantId && alert.status === 'open' && <button className="button secondary" onClick={() => { setError(''); setReview(alert); }}>Registrar revisión</button>}</div></article>)}</div> : <EmptyState title={data.alerts.length ? 'No hay observaciones con estos filtros' : 'Sin observaciones en las reglas locales'}>Esto no certifica ausencia de fraude. Continúa revisando destinatario e importe de cada solicitud.</EmptyState>}</section>}
      {tab === 'rules' && data.rules && configure && <GuardianRuleForm key={data.rules.version} rules={data.rules} onSave={async (value) => { await api(`${base}/rules`, 'PUT', value); setMessage('Reglas actualizadas. Las nuevas solicitudes usarán esta versión.'); resource.reload(); }} />}
      {tab === 'audit' && configure && <section className="card"><header className="panel-heading"><div><h2>Historial de decisiones</h2><p>Últimos 100 eventos de Guardián de este comercio.</p></div></header>{data.audit.length ? <div className="table-scroll"><table className="data-table"><thead><tr><th>Fecha</th><th>Acción</th><th>Detalle</th><th>Reglas</th></tr></thead><tbody>{data.audit.map((entry) => <tr key={entry.id}><td>{formatDate(entry.createdAt, timeZone)}</td><td>{entry.action}</td><td className="audit-details">{entry.details}</td><td>v{entry.ruleVersion}</td></tr>)}</tbody></table></div> : <EmptyState title="El historial se construye con cada decisión">Los cambios de reglas, revisiones y evaluaciones nuevas aparecerán aquí.</EmptyState>}</section>}
    </>}
    {review && <Dialog title="Registrar revisión" onClose={() => setReview(null)}><form className="form-stack" onSubmit={async (event) => { event.preventDefault(); const note = String(new FormData(event.currentTarget).get('note')); setBusy(true); setError(''); try { await api(`${base}/review`, 'POST', { chargeId: review.chargeId, alertId: review.id, version: review.ruleVersion, note }); setReview(null); resource.reload(); setMessage('Revisión registrada. Los pagos permanecen sin cambios.'); } catch (caught) { setError((caught as Error).message); } finally { setBusy(false); } }}><p className="muted">Documenta la revisión de {review.reference}. Esta acción no autoriza una transferencia ni elimina la observación original.</p><label>Nota de revisión<textarea name="note" rows={4} required maxLength={500} /></label>{error && <div className="form-error" role="alert">{error}</div>}<button className="button primary" disabled={busy}>Guardar revisión</button></form></Dialog>}
  </>;
}
function LinkResult({ result }: { result: LinkAssessment }) { return <div className={`link-result result-${result.decision}`} role="status"><strong>{result.title}</strong>{result.merchantName && <span>{result.merchantName}</span>}<ul>{result.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul></div>; }
function GuardianRuleForm({ rules, onSave }: { rules: GuardianRules; onSave: (rules: GuardianRules) => Promise<void> }) {
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  return <section className="card settings-panel"><div className="section-heading"><span className="section-icon tone-pink"><Settings2 size={22} /></span><div><h2>Reglas de nuevas solicitudes</h2><p>Las actualizaciones crean una versión y conservan la auditoría anterior.</p></div><Badge tone="purple">v{rules.version}</Badge></div><form className="form-stack" onSubmit={async (event) => { event.preventDefault(); const values = new FormData(event.currentTarget); setBusy(true); setError(''); try { await onSave({ version: rules.version, reviewAboveCents: Math.round(Number(values.get('review')) * 100), denyAboveCents: Math.round(Number(values.get('deny')) * 100), burstLimit: Number(values.get('burst')), windowMinutes: Number(values.get('window')) }); } catch (caught) { setError((caught as Error).message); } finally { setBusy(false); } }}><div className="form-grid"><label>Solicitar confirmación por encima de (MXN)<input type="number" name="review" defaultValue={(rules.reviewAboveCents / 100).toFixed(2)} min="0.01" max="9999999.99" step="0.01" required /></label><label>Detener importes superiores a (MXN)<input type="number" name="deny" defaultValue={(rules.denyAboveCents / 100).toFixed(2)} min="0.01" max="9999999.99" step="0.01" required /></label><label>Solicitudes para revisar frecuencia<input type="number" name="burst" defaultValue={rules.burstLimit} min="1" max="1000" required /></label><label>Ventana de frecuencia (minutos)<input type="number" name="window" defaultValue={rules.windowMinutes} min="1" max="1440" required /></label></div><div className="connection-notice"><ShieldAlert size={21} /><p>La confirmación comprueba que el solicitante revisó los datos. No certifica un comercio ni sustituye la validación bancaria. Las reglas no congelan ni revierten pagos existentes.</p></div>{error && <div className="form-error" role="alert">{error}</div>}<button className="button primary" disabled={busy}>Guardar reglas</button></form></section>;
}
export function PublicGuardian({ token }: { token: string }) {
  const resource = useResource<LinkAssessment | null>(`/api/public/charges/${encodeURIComponent(token)}/guardian`, null);
  return <section className="card public-guardian-card"><h2><ShieldCheck size={19} />Guardián</h2>{resource.loading ? <p className="muted">Comprobando enlace…</p> : resource.error || !resource.value ? <div className="connection-notice"><Link2 size={18} /><p>No fue posible comprobar el enlace. No se ha emitido una validación.</p></div> : <LinkResult result={resource.value} />}</section>;
}

const decisionIcon = { ok: ShieldCheck, warning: ShieldAlert, danger: ShieldX };
const linkSeverity = { recognized: 'ok', warning: 'warning', unknown: 'danger' } as const;
function LinkVerdict({ result }: { result: LinkAssessment }) {
  const severity = linkSeverity[result.decision]; const Icon = decisionIcon[severity];
  return <div className={`qr-verdict verdict-${severity}`} role="status" data-testid="qr-verdict" data-decision={`LINK_${result.decision}`}>
    <div className="qr-verdict-head"><Icon size={26} aria-hidden="true" /><strong>{result.title}</strong></div>
    {result.merchantName && <dl className="qr-verdict-facts"><div><dt>Comercio</dt><dd>{result.merchantName}</dd></div></dl>}
    <ul>{result.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
  </div>;
}
function QrVerificationResult({ result }: { result: QrVerification }) {
  const Icon = decisionIcon[result.severity];
  return <div className={`qr-verdict verdict-${result.severity}`} role="status" data-testid="qr-verdict" data-decision={result.decision}>
    <div className="qr-verdict-head"><Icon size={26} aria-hidden="true" /><strong>{result.title}</strong></div>
    {result.reference && <dl className="qr-verdict-facts"><div><dt>Comercio</dt><dd>{result.merchantName}</dd></div><div><dt>Referencia</dt><dd>{result.reference}</dd></div><div><dt>Importe</dt><dd>{money(result.amountCents ?? 0)} MXN</dd></div>{result.decision === 'AUTHENTIC' && result.expiresAt && <div><dt>Vigente hasta</dt><dd><Clock3 size={12} aria-hidden="true" /> {new Date(result.expiresAt).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}</dd></div>}</dl>}
    <ul>{result.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
  </div>;
}
/** Verificador de QR CoDi reutilizable: imagen, referencia + código o contenido pegado. */
export function QrVerifier({ initialReference = '', initialCode = '', autoVerify = false, withLink = true }: { initialReference?: string; initialCode?: string; autoVerify?: boolean; withLink?: boolean }) {
  const [mode, setMode] = useState<'image' | 'code' | 'paste' | 'link'>(initialReference && initialCode ? 'code' : 'image');
  const [reference, setReference] = useState(initialReference);
  const [code, setCode] = useState(initialCode);
  const [qr, setQr] = useState('');
  const [url, setUrl] = useState('');
  const [preview, setPreview] = useState('');
  const [dragging, setDragging] = useState(false);
  const [result, setResult] = useState<QrVerification | null>(null); const [link, setLink] = useState<LinkAssessment | null>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const reset = () => { setResult(null); setLink(null); setError(''); };
  const submit = async (payload: Record<string, string>) => {
    setBusy(true); reset();
    try {
      // Un QR o texto que no es CoDi pero es un enlace (p. ej. el QR del negocio o de /pay) se comprueba como enlace.
      const text = payload.url ?? payload.qr?.trim();
      if (text !== undefined && (payload.url !== undefined || (!isCodiPayload(text) && /^https?:\/\//i.test(text)))) setLink(await api<LinkAssessment>('/api/public/guardian/check-link', 'POST', { url: text }));
      else setResult(await api<QrVerification>('/api/public/guardian/verify-qr', 'POST', payload));
    }
    catch (caught) { setError((caught as Error).message || 'No se pudo verificar ahora. No pagues hasta confirmarlo con el comercio.'); }
    finally { setBusy(false); }
  };
  const fromImage = async (file: File | undefined | null) => {
    if (!file) return;
    reset();
    if (!file.type.startsWith('image/')) { setError('Sube una imagen (foto o captura de pantalla) del QR.'); return; }
    if (file.size > MAX_QR_IMAGE_BYTES) { setError('La imagen pesa más de 10 MB. Usa una captura de pantalla o una foto más ligera.'); return; }
    setPreview((current) => { if (current) URL.revokeObjectURL(current); return URL.createObjectURL(file); });
    setBusy(true);
    const read = await readQrFromImage(file);
    setBusy(false);
    if ('text' in read) { await submit({ qr: read.text }); return; }
    setError(read.error === 'not-found' ? 'No encontramos un QR en la imagen. Prueba con una foto más cercana, nítida y sin reflejos, o con una captura de pantalla.' : 'No se pudo abrir la imagen. Prueba con otro archivo (PNG o JPG).');
  };
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const autoRan = useRef(false);
  useEffect(() => { if (autoVerify && !autoRan.current && initialReference && initialCode) { autoRan.current = true; void submit({ reference: initialReference, code: initialCode }); } }, [autoVerify, initialReference, initialCode]);
  const modes = [{ id: 'image', label: 'Imagen', Icon: ImageUp }, { id: 'code', label: 'Código', Icon: KeyRound }, { id: 'paste', label: 'Pegar', Icon: ClipboardPaste }, ...(withLink ? [{ id: 'link', label: 'Enlace', Icon: Link2 }] as const : [])] as const;
  return <div className="qr-verifier" onPaste={(event) => { const file = Array.from(event.clipboardData.files).find((item) => item.type.startsWith('image/')); if (file) { event.preventDefault(); setMode('image'); void fromImage(file); } }}>
    <div className="segmented verify-modes" role="tablist" aria-label="Forma de verificar">
      {modes.map(({ id, label, Icon }) => <button key={id} type="button" role="tab" aria-selected={mode === id} className={mode === id ? 'active' : ''} onClick={() => { setMode(id); reset(); }}><Icon size={15} />{label}</button>)}
    </div>
    {mode === 'image' && <div className="form-stack">
      <label className={`qr-dropzone ${dragging ? 'is-dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); void fromImage(event.dataTransfer.files[0]); }}>
        <input type="file" accept="image/*" className="sr-only" aria-label="Imagen del QR" onChange={(event) => { void fromImage(event.target.files?.[0]); event.target.value = ''; }} />
        {preview ? <img src={preview} alt="Imagen del QR subida" className="qr-dropzone-preview" /> : <ImageUp size={30} aria-hidden="true" />}
        <strong>{busy ? 'Leyendo QR…' : preview ? 'Subir otra imagen' : 'Sube una foto o captura del QR'}</strong>
        <span>Arrastra, pega (Ctrl+V) o toca para elegir. La imagen se lee en tu dispositivo y no se envía.</span>
      </label>
    </div>}
    {mode === 'code' && <form className="form-stack" onSubmit={(event) => { event.preventDefault(); void submit({ reference, code }); }}>
      <div className="verify-row"><label>Referencia<input value={reference} onChange={(event) => { setReference(event.target.value); setResult(null); }} placeholder="CB-10066" required maxLength={20} autoCapitalize="characters" /></label><label>Código<input value={code} onChange={(event) => { setCode(event.target.value); setResult(null); }} placeholder="GJZ 5G6" required maxLength={9} autoCapitalize="characters" className="verify-code-input" /></label></div>
      <p className="subtle-note">Los encuentras debajo del QR, en el sello “Protegido por Guardián”.</p>
      <button className="button primary full" disabled={busy}><ShieldCheck size={16} />{busy ? 'Verificando…' : 'Verificar'}</button>
    </form>}
    {mode === 'paste' && <form className="form-stack" onSubmit={(event) => { event.preventDefault(); void submit({ qr }); }}>
      <label>Contenido del QR<textarea value={qr} onChange={(event) => { setQr(event.target.value); setResult(null); }} rows={4} required maxLength={4096} placeholder='{"TYP":20,"v":{…},…}' /></label>
      <p className="subtle-note">Escanea el QR con cualquier lector y pega aquí el texto completo.</p>
      <button className="button primary full" disabled={busy}><ShieldCheck size={16} />{busy ? 'Verificando…' : 'Verificar'}</button>
    </form>}
    {mode === 'link' && <form className="form-stack" onSubmit={(event) => { event.preventDefault(); void submit({ url: url.trim() }); }}>
      <label>Enlace de la solicitud o comercio<input type="url" value={url} onChange={(event) => { setUrl(event.target.value); setLink(null); }} required maxLength={2048} placeholder={`${window.location.origin}/pay/…`} /></label>
      <p className="subtle-note">No se visitan sitios externos: solo se compara con los registros de PaySafe.</p>
      <button className="button primary full" disabled={busy}><Search size={16} />{busy ? 'Comprobando…' : 'Verificar enlace'}</button>
    </form>}
    {error && <div className="form-error" role="alert">{error}</div>}
    {result && <QrVerificationResult result={result} />}
    {link && <LinkVerdict result={link} />}
  </div>;
}
/** Página pública /verificar. */
export function VerifyQrPage() {
  const [params] = useSearchParams();
  return <main className="public-page verify-page">
    <section className="card verify-card">
      <header className="verify-header"><span className="section-icon tone-pink"><ShieldCheck size={24} /></span><div><h1>Verificar QR</h1><p>Comprueba que un QR de cobro CoDi fue emitido por PaySafe y a qué comercio pertenece, antes de pagar.</p></div></header>
      <QrVerifier initialReference={params.get('ref') ?? ''} initialCode={params.get('code') ?? ''} autoVerify />
      <p className="guardian-limits">Guardián solo afirma lo que consta en PaySafe: quién emitió el QR, su importe y su estado. No mueve dinero ni sustituye la confirmación de tu banco.</p>
      <Link className="button-plain" to="/">Ir a PaySafe</Link>
    </section>
  </main>;
}
