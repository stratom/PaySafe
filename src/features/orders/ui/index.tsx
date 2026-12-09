import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { MessageCircle, Send, ReceiptText, CheckCircle2, XCircle, ArrowLeft, ExternalLink, Inbox, Clock3, ShoppingBag, MessagesSquare, Plus, X, Search, Store } from 'lucide-react';
import { api, ApiError, useResource } from '../../../platform/api';
import { Badge, EmptyState, QrImage, WhatsAppIcon, type Tone } from '../../../ui/primitives';
import { MetricGrid } from '../../../ui/metrics';
import { PageTop } from '../../../ui/page-top';
import { QrSeal } from '../../../ui/qr-seal';
import { money } from '../../../ui/format';
import { MAX_MESSAGE_LENGTH, type ChatCharge, type ChatConversation, type ChatMessage, type ChatOrder, type ChatThread, type OrderStatus } from '../contracts';

const orderLabels: Record<OrderStatus, [string, Tone]> = { requested: ['Por atender', 'amber'], approved: ['Aprobado', 'green'], rejected: ['Rechazado', 'red'], cancelled: ['Cancelado', 'neutral'] };
const chargeLabels: Record<ChatCharge['status'], [string, Tone]> = { pending: ['Por pagar', 'amber'], partial: ['Pago parcial', 'purple'], paid: ['Pagado', 'green'], expired: ['Vencido', 'neutral'], cancelled: ['Cancelado', 'red'] };
const time = (iso: string) => new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
const day = (iso: string) => { const date = new Date(iso); const today = new Date(); return date.toDateString() === today.toDateString() ? time(iso) : date.toLocaleDateString('es-MX', { day: '2-digit', month: 'short' }); };
function preview(message: ChatMessage | null) {
  if (!message) return 'Sin mensajes todavía';
  if (message.kind === 'order') return `🧾 Pedido: ${message.body}`;
  if (message.kind === 'charge') return '💳 Cobro enviado';
  if (message.kind === 'paid') return `✅ Pago recibido ${money(Number(message.body))}`;
  if (message.kind === 'rejected') return `Pedido rechazado: ${message.body}`;
  return message.body;
}

/** Avisos en tiempo real (SSE) con sondeo lento de respaldo. */
function useChatEvents(onEvent: (conversationId: string) => void) {
  const handler = useRef(onEvent); handler.current = onEvent;
  useEffect(() => {
    let source: EventSource | null = null;
    if (typeof EventSource !== 'undefined') {
      source = new EventSource('/api/chat/stream');
      source.addEventListener('chat', (event) => { try { handler.current(JSON.parse((event as MessageEvent).data).conversationId); } catch { /* evento malformado */ } });
    }
    const poll = window.setInterval(() => handler.current(''), 15_000);
    return () => { source?.close(); window.clearInterval(poll); };
  }, []);
}

export function OrdersPage({ merchantId, onOpenCharge, chargePanel }: { merchantId?: string; onOpenCharge?: (id: string) => void; chargePanel?: (context: ChatChargePanelContext) => ReactNode }) {
  const side = merchantId ? 'merchant' : 'buyer';
  const base = merchantId ? `/api/merchants/${merchantId}` : '/api/account';
  const list = useResource<ChatConversation[]>(`${base}/conversations`, []);
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('c') ?? '';
  const select = (id: string) => setParams(id ? { c: id } : {}, { replace: false });
  const [thread, setThread] = useState<ChatThread | null>(null);
  const [threadError, setThreadError] = useState('');
  const loadedFor = useRef('');

  const loadThread = useCallback(async (id: string, incremental: boolean) => {
    if (!id) return;
    const after = incremental && loadedFor.current === id && thread?.messages.length ? thread.messages[thread.messages.length - 1].cursor : 0;
    try {
      const next = await api<ChatThread>(`${base}/conversations/${id}${after ? `?after=${after}` : ''}`);
      setThreadError('');
      setThread((current) => after && current && loadedFor.current === id ? { messages: [...current.messages, ...next.messages.filter((item) => !current.messages.some((old) => old.id === item.id))], orders: next.orders, charges: next.charges } : next);
      loadedFor.current = id;
    } catch (caught) { setThreadError((caught as Error).message); }
  }, [base, thread]);

  useEffect(() => { setThread(null); loadedFor.current = ''; if (selectedId) void loadThread(selectedId, false); }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps
  useChatEvents((conversationId) => { list.refresh(); if (selectedId && (!conversationId || conversationId === selectedId)) void loadThread(selectedId, true); });
  useEffect(() => { if (!selectedId && list.value.length && window.matchMedia('(min-width: 901px)').matches) select(list.value[0].id); }, [list.value.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const selected = list.value.find((item) => item.id === selectedId);
  const pending = list.value.reduce((sum, item) => sum + item.openOrders, 0);
  const unread = list.value.reduce((sum, item) => sum + item.unread, 0);
  const after = () => { list.refresh(); void loadThread(selectedId, true); };
  const panelContext: ChatChargePanelContext = useMemo(() => {
    const pendingOrder = thread?.orders.filter((order) => order.status === 'requested').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
    const message = thread && [...thread.messages].reverse().find((item) => item.kind === 'charge');
    return { conversationId: selectedId, buyerName: selected?.buyerName ?? 'cliente', pendingOrder, latestCharge: message && thread ? thread.charges[message.body] ?? null : null, refresh: after };
  }, [thread, selectedId, selected?.buyerName]); // eslint-disable-line react-hooks/exhaustive-deps
  const [picking, setPicking] = useState(false);
  const showPicker = !merchantId && (picking || (!list.loading && !list.error && !list.value.length));

  return <div className="orders-page">
    <PageTop title="WhatsApp." metrics={<MetricGrid items={[
      { label: 'Conversaciones', value: list.value.length, detail: merchantId ? 'Clientes que te han escrito' : 'Comercios con los que hablas', Icon: MessagesSquare, tone: 'pink' },
      { label: merchantId ? 'Por atender' : 'Esperando respuesta', value: pending, detail: 'Pedidos del chat sin aprobar ni rechazar', Icon: ShoppingBag, tone: 'amber' },
      { label: 'Sin leer', value: unread, detail: 'Mensajes nuevos', Icon: Inbox, tone: 'purple' },
    ]} />} />
    <div className={`orders-workspace ${merchantId && selectedId ? 'with-panel' : ''}`}>
    <section className={`card chat-layout ${selectedId ? 'has-thread' : ''}`}>
      <aside className="chat-list" aria-label="Conversaciones">
        {!merchantId && <div className="chat-list-bar"><strong>{showPicker ? 'Nuevo chat' : 'Conversaciones'}</strong>{list.value.length > 0 && <button className="button-plain" onClick={() => setPicking((value) => !value)}>{picking ? <><X size={14} />Cerrar</> : <><Plus size={14} />Nuevo chat</>}</button>}</div>}
        {showPicker ? <MerchantPicker onOpened={(id) => { setPicking(false); list.refresh(); select(id); }} /> : list.loading ? <p className="muted chat-pad">Cargando conversaciones…</p> : list.error ? <div className="form-error chat-pad" role="alert">{list.error}</div> : !list.value.length
          ? <EmptyState title={merchantId ? 'Aún no hay pedidos' : 'Aún no tienes conversaciones'}>{merchantId ? 'Comparte el QR o el enlace de tu negocio: tus clientes podrán escribirte y hacer pedidos aquí.' : 'Abre el QR o el enlace de un comercio y toca «Hacer pedido por chat».'}</EmptyState>
          : list.value.map((item) => <button key={item.id} className={`chat-list-item ${item.id === selectedId ? 'active' : ''}`} onClick={() => select(item.id)}>
              <span className="chat-avatar" aria-hidden="true">{(merchantId ? item.buyerName : item.merchantName ?? '?').slice(0, 1).toUpperCase()}</span>
              <span className="chat-list-body"><span className="chat-list-top"><strong>{merchantId ? item.buyerName : item.merchantName}</strong><small>{day(item.lastMessageAt)}</small></span>
                <span className="chat-list-preview">{preview(item.lastMessage)}</span></span>
              {(item.unread > 0 || item.openOrders > 0) && <span className="chat-list-badges">{item.unread > 0 && <span className="chat-unread" aria-label={`${item.unread} sin leer`}>{item.unread}</span>}{merchantId && item.openOrders > 0 && <span className="chat-open" title="Pedidos por atender"><ShoppingBag size={11} />{item.openOrders}</span>}</span>}
            </button>)}
      </aside>
      <div className="chat-thread">
        {!selectedId ? <div className="chat-placeholder"><MessageCircle size={34} /><p>Elige una conversación.</p></div>
          : <>
            <header className="chat-thread-head"><button className="icon-button chat-back" onClick={() => select('')} aria-label="Volver a conversaciones"><ArrowLeft size={15} /></button><span className="chat-avatar" aria-hidden="true">{((merchantId ? selected?.buyerName : selected?.merchantName) ?? '·').slice(0, 1).toUpperCase()}</span><div><h2>{merchantId ? selected?.buyerName : selected?.merchantName}</h2><small>{merchantId ? 'Cliente' : 'Comercio'} · los cobros de este chat los genera PaySafe</small></div></header>
            {threadError && <div className="form-error chat-pad" role="alert">{threadError}</div>}
            {!thread ? <p className="muted chat-pad">Cargando mensajes…</p> : <Messages thread={thread} side={side} conversationId={selectedId} onChanged={after} onOpenCharge={onOpenCharge} />}
            <Composer side={side} base={base} conversationId={selectedId} onSent={after} />
          </>}
      </div>
    </section>
    {merchantId && selected && thread && chargePanel && <aside className="chat-charge-panel" aria-label={`Cobrar a ${selected?.buyerName ?? 'cliente'}`}>{chargePanel(panelContext)}</aside>}
    </div>
  </div>;
}

/** Lo que la composición de la app necesita para dibujar el panel de cobro del vendedor junto al chat. */
export interface ChatChargePanelContext { conversationId: string; buyerName: string; pendingOrder: ChatOrder | null; latestCharge: ChatCharge | null; refresh: () => void }

function Messages({ thread, side, conversationId, onChanged, onOpenCharge }: { thread: ChatThread; side: 'buyer' | 'merchant'; conversationId: string; onChanged: () => void; onOpenCharge?: (id: string) => void }) {
  const end = useRef<HTMLDivElement>(null);
  const orders = useMemo(() => new Map(thread.orders.map((order) => [order.id, order])), [thread.orders]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [thread.messages.length]);
  if (!thread.messages.length) return <div className="chat-messages"><div className="chat-placeholder"><MessageCircle size={30} /><p>{side === 'buyer' ? 'Escribe tu pedido abajo y toca «Pedir». El comercio te enviará el cobro aquí mismo.' : 'Todavía no hay mensajes.'}</p></div></div>;
  return <div className="chat-messages" aria-live="polite">
    {thread.messages.map((message) => {
      const mine = message.sender === side;
      const order = message.orderId ? orders.get(message.orderId) : undefined;
      if (message.kind === 'paid') return <div key={message.id} className="chat-system chat-paid"><CheckCircle2 size={14} />Pago recibido · {money(Number(message.body))}<small>{time(message.createdAt)}</small></div>;
      if (message.kind === 'cancelled') return <div key={message.id} className="chat-system"><XCircle size={14} />{message.body}<small>{time(message.createdAt)}</small></div>;
      return <div key={message.id} className={`chat-row ${mine ? 'mine' : ''}`}>
        <div className={`chat-bubble kind-${message.kind}`}>
          {message.kind === 'text' && <p>{message.body}</p>}
          {message.kind === 'rejected' && <p><XCircle size={13} /> <strong>Pedido rechazado.</strong> {message.body}</p>}
          {message.kind === 'order' && order && <OrderCard order={order} side={side} conversationId={conversationId} onChanged={onChanged} />}
          {message.kind === 'charge' && <ChargeCard charge={thread.charges[message.body]} side={side} onOpenCharge={onOpenCharge} />}
          <small className="chat-time">{time(message.createdAt)}</small>
        </div>
      </div>;
    })}
    <div ref={end} />
  </div>;
}

function OrderCard({ order, side, conversationId, onChanged }: { order: ChatOrder; side: 'buyer' | 'merchant'; conversationId: string; onChanged: () => void }) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [label, tone] = orderLabels[order.status];
  const cancel = async () => { setBusy(true); setError(''); try { await api(`/api/account/conversations/${conversationId}/orders/${order.id}/cancel`, 'POST', {}); onChanged(); } catch (caught) { setError((caught as Error).message); } finally { setBusy(false); } };
  return <div className="chat-order">
    <div className="chat-card-head"><ReceiptText size={15} /><strong>Pedido</strong><Badge tone={tone}>{label}</Badge></div>
    <p className="chat-order-text">{order.description}</p>
    {order.amountCents !== null && <p className="chat-order-amount">{money(order.amountCents)} MXN</p>}
    {side === 'merchant' && order.status === 'requested' && <p className="muted chat-order-hint">Cóbralo en la tarjeta «Nuevo cobro» →</p>}
    {side === 'buyer' && order.status === 'requested' && <button className="button-plain danger-text" disabled={busy} onClick={() => void cancel()}>Cancelar pedido</button>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}

/** Tarjeta de cobro con el mismo diseño que la de Cobros: negocio, referencia, QR CoDi con sello, importe, cliente y vigencia. */
function ChargeCard({ charge, side, onOpenCharge, heading }: { charge?: ChatCharge; side: 'buyer' | 'merchant'; onOpenCharge?: (id: string) => void; heading?: string }) {
  if (!charge) return <p className="muted">Cobro no disponible.</p>;
  const [label, tone] = chargeLabels[charge.status];
  const open = charge.status === 'pending' || charge.status === 'partial';
  const minutes = Math.max(0, Math.ceil((new Date(charge.expiresAt).getTime() - Date.now()) / 60_000));
  const expiry = charge.status === 'paid' ? 'Saldo cubierto' : charge.status === 'cancelled' ? 'Solicitud cancelada' : open && minutes > 0 ? `Vence en ${minutes > 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`}` : 'Vigencia terminada';
  const placeholder = charge.status === 'paid' ? 'Cobro pagado' : charge.status === 'cancelled' ? 'Cobro cancelado' : charge.status === 'expired' ? 'Cobro vencido' : side === 'buyer' ? 'Ábrelo para generar el QR' : 'QR no generado';
  return <div className="card charge-card chat-charge" data-testid="chat-charge">
    {heading && <header className="card-header"><h2>{heading}</h2><CheckCircle2 size={16} className="green-text" /></header>}
    <div className="charge-content">
      <div className="business-identity"><span className="business-monogram"><Store size={21} /></span><div><h3>{charge.businessName}</h3><span>Solicitud de pago</span></div></div>
      <div className="charge-reference"><span>{charge.reference}</span><Badge tone={tone}>{label}</Badge></div>
      <div className="charge-front"><div className="charge-hero">
        <div className="charge-qr"><span className="eyebrow">QR CODI</span>
          {open && charge.qr ? <QrImage value={charge.qr.qrString} label="QR CoDi" download={`QR-CoDi-${charge.reference}`} />
            : <div className={`qr-pending ${charge.status === 'paid' ? 'qr-pending-done' : ''}`}><div className="qr-pending-art" aria-hidden="true"><QrImage value={`paysafe:${charge.id}`} /><span className="qr-pending-scan" /></div><div className="qr-pending-overlay"><span className="qr-pending-label">{placeholder}</span></div></div>}
          <span className="qr-caption">{open && charge.qr ? `Escanea con tu banco (CoDi)${charge.qr.isTestAmount ? ` · prueba ${money(charge.qr.chargedAmountCents)}` : ''}` : charge.status === 'paid' ? 'Saldo cubierto' : 'QR aún no generado'}</span>
          {open && charge.qr?.verifyCode && <QrSeal reference={charge.reference} code={charge.qr.verifyCode} />}
        </div>
        <div className="charge-info">
          <div className="charge-amount">{money(charge.amountCents)}<small>MXN</small></div>
          <p className="charge-customer">{charge.customer}</p>
          <p className="charge-concept">{charge.concept}</p>
          {charge.status === 'partial' && <div className="partial-balance">Saldo {money(charge.balanceCents)}</div>}
          <div className="charge-meta"><span className="expiry-label"><Clock3 size={13} />{expiry}</span><span className="channel"><WhatsAppIcon size={13} />WhatsApp</span></div>
        </div>
      </div></div>
    </div>
    <div className="charge-actions">
      {side === 'buyer' ? <a className={`button ${open ? 'primary' : 'secondary'} full`} href={`/pay/${charge.publicToken}`} target="_blank" rel="noopener"><ExternalLink size={14} />{open ? 'Abrir para pagar' : 'Ver cobro'}</a>
        : onOpenCharge && <button className="button secondary full" onClick={() => onOpenCharge(charge.id)}><ExternalLink size={14} />Ver en Cobros</button>}
    </div>
  </div>;
}

function Composer({ side, base, conversationId, onSent }: { side: 'buyer' | 'merchant'; base: string; conversationId: string; onSent: () => void }) {
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const send = async (asOrder: boolean) => {
    if (!text.trim() || busy) return;
    setBusy(true); setError('');
    try { await api(`${base}/conversations/${conversationId}/${asOrder ? 'orders' : 'messages'}`, 'POST', { text }); setText(''); onSent(); }
    catch (caught) { setError((caught as Error).message); } finally { setBusy(false); }
  };
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send(false); } };
  return <form className="chat-composer" onSubmit={(event) => { event.preventDefault(); void send(false); }}>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="chat-composer-row">
      <textarea aria-label="Mensaje" rows={1} maxLength={MAX_MESSAGE_LENGTH} placeholder={side === 'buyer' ? 'Escribe tu pedido o un mensaje…' : 'Escribe un mensaje…'} value={text} onChange={(event) => setText(event.target.value)} onKeyDown={onKey} />
      {side === 'buyer' && <button type="button" className="button primary" disabled={busy || !text.trim() || text.trim().length > 500} onClick={() => void send(true)} title="Enviar como pedido al comercio"><ShoppingBag size={15} />Pedir</button>}
      <button className={`button ${side === 'buyer' ? 'secondary' : 'primary'}`} disabled={busy || !text.trim()} aria-label="Enviar mensaje"><Send size={15} /></button>
    </div>
  </form>;
}

interface DirectoryEntry { name: string; slug: string; own: boolean; history: boolean; conversationId: string | null }
/** Elegir comercio para un chat nuevo: tus comercios y los que ya te cobraron, o búsqueda por nombre. */
function MerchantPicker({ onOpened }: { onOpened: (conversationId: string) => void }) {
  const [query, setQuery] = useState(''); const [items, setItems] = useState<DirectoryEntry[] | null>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState('');
  useEffect(() => {
    const term = query.trim(); if (term.length === 1) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => { api<DirectoryEntry[]>(`/api/account/merchants${term ? `?q=${encodeURIComponent(term)}` : ''}`, 'GET', undefined, controller.signal).then((value) => { setItems(value); setError(''); }).catch((caught: Error) => { if (caught.name !== 'AbortError') setError(caught.message); }); }, term ? 250 : 0);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [query]);
  const open = async (entry: DirectoryEntry) => {
    if (entry.conversationId) { onOpened(entry.conversationId); return; }
    setBusy(entry.slug); setError('');
    try { onOpened((await api<{ id: string }>('/api/account/conversations', 'POST', { slug: entry.slug })).id); }
    catch (caught) { setError((caught as Error).message); } finally { setBusy(''); }
  };
  const searching = query.trim().length >= 2;
  return <div className="merchant-picker">
    <label className="search-field"><Search size={15} /><input aria-label="Buscar comercio" placeholder="Buscar comercio por nombre" value={query} onChange={(event) => setQuery(event.target.value)} autoFocus /></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    {items === null ? <p className="muted chat-pad">Cargando comercios…</p> : !items.length
      ? <p className="muted chat-pad">{searching ? 'No encontramos comercios con ese nombre.' : 'Busca un comercio por su nombre, o abre su QR o enlace y toca «Hacer pedido por chat».'}</p>
      : <>{!searching && <p className="merchant-picker-caption">Tus comercios y donde ya tienes solicitudes</p>}
        {items.map((entry) => <button key={entry.slug} className="chat-list-item" disabled={busy === entry.slug} onClick={() => void open(entry)}>
          <span className="chat-avatar" aria-hidden="true"><Store size={16} /></span>
          <span className="chat-list-body"><strong className="merchant-picker-name">{entry.name}</strong><span className="chat-list-preview">{entry.own ? 'Tu comercio · para probar como cliente' : entry.conversationId ? 'Ya tienes un chat' : entry.history ? 'Ya tienes solicitudes aquí' : 'Comercio en PaySafe'}</span></span>
          <MessageCircle size={16} className="merchant-picker-go" />
        </button>)}</>}
  </div>;
}

/** Botón de la página pública del negocio: abre (o retoma) la conversación con ese comercio. */
export function StartChatButton({ slug }: { slug: string }) {
  const navigate = useNavigate(); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  return <div className="start-chat">
    <button className="button primary full" disabled={busy} onClick={async () => {
      setBusy(true); setError('');
      try { const conv = await api<{ id: string }>('/api/account/conversations', 'POST', { slug }); navigate(`/account/pedidos?c=${encodeURIComponent(conv.id)}`); }
      catch (caught) { const failure = caught as ApiError; if (failure.status === 401) navigate(`/login?next=${encodeURIComponent(`/business/${slug}`)}`); else setError(failure.message); }
      finally { setBusy(false); }
    }}><MessageCircle size={16} />{busy ? 'Abriendo chat…' : 'Hacer pedido por chat'}</button>
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
