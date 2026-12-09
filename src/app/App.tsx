import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Copy, ExternalLink, Check, Store } from 'lucide-react';
import { MerchantShell } from './shells/MerchantShell';
import { ChatChargePanel } from './chat-charge-panel';
import { BuyerShell } from './shells/BuyerShell';
import { GuardianPage, PublicGuardian, VerifyQrPage } from '../features/fraud-shield/ui';
import { OrdersPage, StartChatButton } from '../features/orders/ui';
import { CalendarPage } from '../features/scheduling/ui';
import { ChargesPage, MovementsPage, ChargeForm, PersonalRequestsPage, PersonalMovementsPage, useBuyerRequests, PublicChargePage, BusinessRequestPage, usePayments, CollectPanel, type InstrumentKind } from '../features/payments/ui';
import { CollectionMetrics, PersonalMetrics, MerchantAnalyticsPage, PersonalAnalyticsPage } from '../features/reporting/ui';
import { BusinessLinkBanner, SettingsPage, useMerchantSettings } from '../features/merchant/ui';
import { WhatsAppPage, useSharing, PersonalWhatsAppPage, PersonalShareDialog } from '../features/whatsapp/ui';
import { composeMessage, whatsappLink } from '../features/whatsapp/contracts';
import { balanceAmount, chargeStatus, type Charge, type NewChargeInput, type PersonalCharge } from '../features/payments/contracts';
import { canConfigure, canManageMembers } from '../features/identity-access/contracts';
import { IdentityContext, useIdentityProvider, useIdentity, AuthPage, SpacesPage, PersonalSettingsPage, TeamPage, InvitationPage, AccessDenied } from '../features/identity-access/ui';
import { Dialog, Feedback, QrImage, WhatsAppIcon } from '../ui/primitives';
import { money } from '../ui/format';

export function App() { const provider = useIdentityProvider(); return <IdentityContext.Provider value={provider.value}><ApplicationRoutes /></IdentityContext.Provider>; }
function ApplicationRoutes() {
  const identity = useIdentity();
  if (identity.loading) return <div className="service-state" role="status"><span className="brand"><span>Pay</span>Safe.</span><p>Preparando tu espacio…</p></div>;
  if (identity.error) return <div className="service-state"><h1>No pudimos conectar</h1><p role="alert">{identity.error}</p><button className="button primary" onClick={() => void identity.refresh()}>Reintentar</button></div>;
  return <Routes>
    <Route path="/" element={<Navigate to={identity.session ? '/spaces' : '/login'} replace />} />
    <Route path="/login" element={<AuthRoute mode="login" />} /><Route path="/register" element={<AuthRoute mode="register" />} />
    <Route path="/spaces" element={identity.session ? <SpacesPage /> : <Navigate to="/login" replace />} />
    <Route path="/merchant/*" element={!identity.session ? <Navigate to="/login" replace /> : !identity.selected ? <Navigate to="/spaces" replace /> : <MerchantWorkspace key={identity.selected.merchantId} />} />
    <Route path="/account/*" element={identity.session ? <BuyerWorkspace key={identity.session.user.id} /> : <Navigate to="/login" replace />} />
    <Route path="/pay/:id" element={<PublicChargeRoute />} /><Route path="/business/:slug" element={<BusinessRoute />} /><Route path="/join/:token" element={<InvitationRoute />} /><Route path="/verificar" element={<VerifyQrPage />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>;
}
function AuthRoute({ mode }: { mode: 'login' | 'register' }) { const identity = useIdentity(); const [params] = useSearchParams(); const next = params.get('next'); return identity.session ? <Navigate to={next && (next.startsWith('/join/') || /^\/business\/[a-z0-9-]+$/.test(next)) ? next : '/spaces'} replace /> : <AuthPage key={mode} mode={mode} />; }
function PublicChargeRoute() { const token = useParams().id ?? ''; return <><PublicChargePage token={token} /><PublicGuardian token={token} /></>; }
function BusinessRoute() { const slug = useParams().slug ?? ''; return <BusinessRequestPage slug={slug} extra={<StartChatButton slug={slug} />} />; }
function InvitationRoute() { return <InvitationPage token={useParams().token ?? ''} />; }


function BuyerWorkspace() {
  const userName = useIdentity().session!.user.name;
  const resource = useBuyerRequests(); const navigate = useNavigate();
  const [selectedId, setSelectedId] = useState<string | null>(null); const [share, setShare] = useState<PersonalCharge | null>(null);
  const openRequest = (id: string) => { setSelectedId(id || null); resource.reload(); navigate('/account'); };
  const requestsView = (content: ReactNode) => resource.loading ? <div className="service-state" role="status">Cargando tus solicitudes…</div> : resource.error ? <section className="card personal-error"><div className="form-error" role="alert">{resource.error}</div><button className="button secondary" onClick={resource.reload}>Reintentar</button></section> : content;
  return <><BuyerShell><Routes>
    <Route index element={requestsView(<PersonalRequestsPage requests={resource.value} metrics={<PersonalMetrics requests={resource.value} />} selectedId={selectedId} onSelect={setSelectedId} onShare={setShare} onRefresh={resource.reload} />)} />
    <Route path="movements" element={<PersonalMovementsPage onOpenRequest={openRequest} />} />
    <Route path="whatsapp" element={requestsView(<PersonalWhatsAppPage requests={resource.value} onShare={setShare} onOpenRequest={openRequest} />)} />
    <Route path="pedidos" element={<OrdersPage />} />
    <Route path="guardian" element={<GuardianPage onOpenCharge={openRequest} />} />
    <Route path="analytics" element={requestsView(<PersonalAnalyticsPage requests={resource.value} />)} />
    <Route path="calendar" element={<CalendarPage userName={userName} onOpenCharge={openRequest} />} />
    <Route path="reports" element={<Navigate to="/account/analytics" replace />} />
    <Route path="informes" element={<Navigate to="/account/analytics" replace />} />
    <Route path="settings" element={<PersonalSettingsPage />} />
    <Route path="profile" element={<Navigate to="/account/settings" replace />} />
    <Route path="*" element={<Navigate to="/account" replace />} />
  </Routes></BuyerShell>{share && <PersonalShareDialog request={share} onClose={() => setShare(null)} />}</>;
}

type Modal = { kind: 'create' } | { kind: 'collect'; charge: Charge; method: InstrumentKind } | { kind: 'qr'; charge?: Charge } | { kind: 'share'; charge?: Charge } | { kind: 'cancel'; charge: Charge } | null;
function MerchantWorkspace() {
  const identity = useIdentity(); const selected = identity.selected!; const configure = canConfigure(selected.role);
  const payments = usePayments(selected.merchantId); const merchant = useMerchantSettings(selected.merchantId, configure); const sharing = useSharing(selected.merchantId); const navigate = useNavigate();
  const [now, setNow] = useState(Date.now()); const [modal, setModal] = useState<Modal>(null); const [feedback, setFeedback] = useState(''); const [actionError, setActionError] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(timer); }, []);
  useEffect(() => { if (!feedback) return; const timer = window.setTimeout(() => setFeedback(''), 6000); return () => clearTimeout(timer); }, [feedback]);
  const { settings } = merchant; const { state } = payments;
  const businessUrl = `${window.location.origin}/business/${settings.slug}`;
  const urlFor = (charge?: Charge) => charge ? `${window.location.origin}/pay/${charge.publicToken}` : businessUrl;
  const openCharge = (id: string) => { payments.select(id); navigate('/merchant'); };
  const copy = async (url: string) => { try { await navigator.clipboard.writeText(url); setFeedback('Enlace copiado.'); } catch { setFeedback('No se pudo copiar. Abre el QR para seleccionar el enlace.'); } };
  const create = async (input: NewChargeInput) => { await payments.create(input); setModal(null); navigate('/merchant'); setFeedback('Cobro creado.'); };
  const openShare = (charge?: Charge) => { if (charge && (charge.cancelledAt || (Date.parse(charge.expiresAt) <= Date.now() && balanceAmount(charge, state.movements) > 0))) { setFeedback('La solicitud ya no está vigente. Crea un nuevo cobro.'); return; } setModal({ kind: 'share', charge }); };
  const markShared = async (id: string) => { try { await sharing.markShared(id); setFeedback('Compartición registrada por el operador.'); return true; } catch (caught) { setActionError((caught as Error).message); return false; } };
  const notices = [payments.notice, merchant.notice, sharing.notice].filter(Boolean);
  if (payments.loading || merchant.loading || sharing.loading) return <MerchantShell name={selected.name}><div className="service-state" role="status">Cargando comercio…</div></MerchantShell>;
  if (notices.length) return <MerchantShell name={selected.name}><div className="form-error" role="alert">{notices.join(' ')}</div><button className="button secondary" onClick={() => { payments.reload(); merchant.reload(); sharing.reload(); }}>Reintentar</button></MerchantShell>;
  const page = <ChargesPage state={state} businessName={settings.name} timeZone={settings.timeZone} now={now} mayCancel={configure} metrics={<CollectionMetrics state={state} timeZone={settings.timeZone} now={now} />} banner={<BusinessLinkBanner onQr={() => setModal({ kind: 'qr' })} onShare={() => openShare()} />} onSelect={payments.select} onCreate={() => setModal({ kind: 'create' })} onShare={openShare} onQr={(charge) => setModal({ kind: 'qr', charge })} onCancel={(charge) => { setActionError(''); setModal({ kind: 'cancel', charge }); }} onCopy={(charge) => void copy(urlFor(charge))} pey={payments.peyStatus} instruments={payments.instruments} onCollect={(charge, method) => { setActionError(''); setModal({ kind: 'collect', charge, method }); }} />;
  return <><MerchantShell name={settings.name}>{actionError && !modal && <div className="form-error" role="alert">{actionError}</div>}<Routes><Route index element={page} /><Route path="movements" element={<MovementsPage state={state} businessName={settings.name} timeZone={settings.timeZone} onOpenCharge={openCharge} />} /><Route path="whatsapp" element={<WhatsAppPage state={state} shares={sharing.shares} timeZone={settings.timeZone} now={now} onShare={openShare} onOpenCharge={openCharge} onMarkShared={(id) => { void markShared(id); }} onSettings={configure ? () => navigate('/merchant/settings') : undefined} />} /><Route path="pedidos" element={<OrdersPage merchantId={selected.merchantId} onOpenCharge={openCharge} chargePanel={(context) => <ChatChargePanel context={context} merchantId={selected.merchantId} state={state} instruments={payments.instruments} pey={payments.peyStatus} businessName={settings.name} timeZone={settings.timeZone} defaultExpiry={settings.expiryMinutes} now={now} mayCancel={configure} refreshPayments={payments.refresh} onShare={openShare} onQr={(charge) => setModal({ kind: 'qr', charge })} onCancel={(charge) => { setActionError(''); setModal({ kind: 'cancel', charge }); }} onCopy={(charge) => void copy(urlFor(charge))} onCollect={(charge, method) => { setActionError(''); setModal({ kind: 'collect', charge, method }); }} />} />} /><Route path="guardian" element={<GuardianPage merchantId={selected.merchantId} configure={configure} timeZone={settings.timeZone} onOpenCharge={openCharge} />} /><Route path="analytics" element={<MerchantAnalyticsPage state={state} timeZone={settings.timeZone} />} /><Route path="calendar" element={<CalendarPage merchantId={selected.merchantId} configure={configure} userName={identity.session!.user.name} onOpenCharge={openCharge} />} /><Route path="reports" element={<Navigate to="/merchant/analytics" replace />} /><Route path="informes" element={<Navigate to="/merchant/analytics" replace />} /><Route path="settings" element={configure ? <SettingsPage settings={settings} onSave={async (next) => { await merchant.save(next); await identity.refresh(true); }} /> : <AccessDenied />} /><Route path="team" element={canManageMembers(selected.role) ? <TeamPage merchantId={selected.merchantId} /> : <AccessDenied />} /><Route path="orders" element={<Navigate to="/merchant" replace />} /><Route path="transactions" element={<Navigate to="/merchant/movements" replace />} /><Route path="*" element={<Navigate to="/merchant" replace />} /></Routes></MerchantShell>
    {feedback && <div className="toast" role="status"><Check size={17} />{feedback}</div>}
    {modal?.kind === 'create' && <Dialog title="Nuevo cobro" onClose={() => setModal(null)}><ChargeForm defaultExpiry={settings.expiryMinutes} onCreate={create} /></Dialog>}
    {modal?.kind === 'qr' && <Dialog title={modal.charge ? `QR · ${modal.charge.reference}` : 'QR del negocio'} onClose={() => setModal(null)}><div className="qr-dialog"><span className="business-monogram"><Store /></span><h3>{settings.name}</h3><p>{modal.charge ? `${modal.charge.customer} · ${money(modal.charge.amountCents)} MXN` : 'Comparte tu enlace para recibir solicitudes de cobro.'}</p><QrImage value={urlFor(modal.charge)} size={230} label="Enlace PaySafe" /><label className="full">Enlace<input readOnly value={urlFor(modal.charge)} onFocus={(event) => event.target.select()} /></label><button className="button secondary full" onClick={() => void copy(urlFor(modal.charge))}><Copy size={16} />Copiar enlace</button><a className="button primary full" href={urlFor(modal.charge)} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} />Abrir enlace</a><p className="subtle-note">Este QR abre la página del enlace. No es un QR bancario CoDi.</p></div></Dialog>}
    {modal?.kind === 'collect' && (() => { const charge = state.charges.find((item) => item.id === modal.charge.id) ?? modal.charge; return <Dialog title={`Cobrar · ${charge.reference}`} onClose={() => setModal(null)}><CollectPanel charge={charge} movements={state.movements} now={now} instruments={payments.instruments} pey={payments.peyStatus} initialKind={modal.method} onIssue={(kind, phone) => payments.issueInstrument(charge.id, { kind, phone: phone || undefined })} onReconcile={() => payments.reconcileCharge(charge.id)} onRefresh={payments.refresh} onCopy={(value) => void copy(value)} /></Dialog>; })()}
    {modal?.kind === 'share' && <ShareDialog initialPhone={modal.charge?.phone ?? ''} message={modal.charge ? composeMessage(chargeStatus(modal.charge, state.movements, now) === 'paid' ? 'Hola {cliente}, el cobro {referencia} tiene el saldo cubierto. Consulta el detalle: {enlace}' : settings.messageTemplate, { cliente: modal.charge.customer, referencia: modal.charge.reference, monto: `${money(balanceAmount(modal.charge, state.movements))} MXN`, enlace: urlFor(modal.charge) }) : `Conoce ${settings.name} y solicita tu cobro: ${businessUrl}`} onClose={() => setModal(null)} onConfirm={modal.charge ? async () => { if (await markShared(modal.charge!.id)) setModal(null); else throw new Error('No se pudo registrar la compartición.'); } : undefined} />}
    {modal?.kind === 'cancel' && <Dialog title="Cancelar solicitud" onClose={() => setModal(null)}><p>¿Cancelar {modal.charge.reference} de {modal.charge.customer} por {money(modal.charge.amountCents)} MXN?</p><p className="muted">El registro se conserva. No se realiza una devolución ni se elimina el historial.</p>{actionError && <div className="form-error" role="alert">{actionError}</div>}<div className="dialog-actions"><button className="button secondary" onClick={() => setModal(null)}>Conservar cobro</button><button className="button danger" disabled={busy} onClick={async () => { setBusy(true); try { await payments.cancel(modal.charge.id); setModal(null); setFeedback('Solicitud cancelada.'); } catch (caught) { setActionError((caught as Error).message); } finally { setBusy(false); } }}>Confirmar cancelación</button></div></Dialog>}
  </>;
}
function ShareDialog({ initialPhone, message, onClose, onConfirm }: { initialPhone: string; message: string; onClose: () => void; onConfirm?: () => Promise<void> }) {
  const [phone, setPhone] = useState(initialPhone); const [text, setText] = useState(message); const [opened, setOpened] = useState(false); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const link = whatsappLink(phone, text);
  return <Dialog title="Compartir por WhatsApp" onClose={onClose}><div className="form-stack"><label>Teléfono del cliente<input value={phone} onChange={(event) => { setPhone(event.target.value); setOpened(false); }} placeholder="10 a 15 dígitos" inputMode="tel" /></label><label>Mensaje<textarea rows={5} maxLength={2000} value={text} onChange={(event) => setText(event.target.value)} /></label>{!link && <p className="subtle-note">Escribe un teléfono válido para abrir la conversación.</p>}{link && text.trim() ? <a className="button whatsapp full" href={link} target="_blank" rel="noopener noreferrer" onClick={() => setOpened(true)}><WhatsAppIcon />Abrir WhatsApp</a> : <button className="button whatsapp" disabled>Abrir WhatsApp</button>}<p className="muted">Confirma el envío en WhatsApp. Abrir la conversación no confirma envío, entrega o lectura.</p>{opened && <Feedback>Conversación abierta. El cobro conserva su estado de pago.</Feedback>}{error && <div className="form-error" role="alert">{error}</div>}{onConfirm && <button className="button secondary full" disabled={busy} onClick={async () => { setBusy(true); try { await onConfirm(); } catch (caught) { setError((caught as Error).message); } finally { setBusy(false); } }}>Ya lo envié · marcar compartido</button>}</div></Dialog>;
}
