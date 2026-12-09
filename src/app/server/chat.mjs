// Composición de Pedidos por chat: une orders (conversaciones y pedidos), payments (cobro y QR),
// merchant (nombre y vigencia) e identity (sesión y membresías). Ver src/features/orders/SPEC.md.
import { ordersService } from '../../features/orders/server/index.mjs';
import { orderConcept } from '../../features/orders/contracts/index.ts';
import { balanceAmount, chargeStatus } from '../../features/payments/contracts/index.ts';
import { transaction } from '../../platform/server/database.mjs';
import { body, fail, json, limiter } from '../../platform/server/http.mjs';

export async function createChat({ db, identity, merchants, payments, capabilities }) {
    const orders = await ordersService(db);
    const sendLimit = limiter(40);
    payments.onPaid(async (paid) => { await orders.chargePaid(paid); });

    async function chargesFor(merchantId, thread) {
        const ids = [...new Set(thread.orders.map((order) => order.chargeId).filter(Boolean))];
        if (!ids.length) return {};
        const state = await payments.state(merchantId);
        const businessName = (await merchants.context(merchantId)).name;
        const result = {};
        for (const id of ids) {
            const charge = state.charges.find((item) => item.id === id);
            if (!charge) continue;
            const { instruments } = await payments.instruments(merchantId, id);
            const qr = instruments.find((item) => item.kind === 'qr' && item.status === 'pending' && item.qrString && item.expiresAt > Date.now()) ?? null;
            result[id] = {
                id, reference: charge.reference, customer: charge.customer, concept: charge.concept, businessName, amountCents: charge.amountCents, balanceCents: balanceAmount(charge, state.movements),
                status: chargeStatus(charge, state.movements), expiresAt: charge.expiresAt, publicToken: charge.publicToken,
                qr: qr ? { qrString: qr.qrString, verifyCode: qr.verifyCode ?? null, isTestAmount: Boolean(qr.isTestAmount), chargedAmountCents: qr.chargedAmountCents } : null,
            };
        }
        return result;
    }
    async function threadView(conv, side, after) {
        const thread = await orders.thread(conv.id, after);
        await orders.markRead(conv.id, side);
        return { ...thread, charges: await chargesFor(conv.merchant_id, thread) };
    }
    const afterParam = (req) => { const value = Number(new URL(req.url, 'http://x').searchParams.get('after') ?? 0); return Number.isSafeInteger(value) && value > 0 ? value : 0; };

    async function stream(req, res, user) {
        const merchantIds = new Set((await identity.memberships(user.id)).map((item) => item.merchantId));
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        res.write('retry: 4000\n\n');
        const unsubscribe = orders.bus.subscribe({ userId: user.id, merchantIds, send: (event) => res.write(`event: chat\ndata: ${JSON.stringify({ conversationId: event.conversationId })}\n\n`) });
        const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000);
        heartbeat.unref?.();
        req.on('close', () => { clearInterval(heartbeat); unsubscribe(); });
    }

    // Cobro del chat: pasa por Guardián como cualquier cobro nuevo (puede pedir confirmación de importe).
    async function createChatCharge(merchantId, actorId, conversation, input, orderDescription) {
        if (!Number.isSafeInteger(input.amountCents) || input.amountCents < 1 || input.amountCents > 99_999_999) fail(400, 'Escribe un importe válido.');
        const concept = typeof input.concept === 'string' && input.concept.trim() ? input.concept.trim() : orderDescription ? orderConcept(orderDescription) : '';
        if (!concept || concept.length > 160) fail(400, 'Escribe un concepto de hasta 160 caracteres.');
        if (input.note !== undefined && (typeof input.note !== 'string' || input.note.length > 500)) fail(400, 'La nota admite hasta 500 caracteres.');
        const note = [orderDescription ? `Pedido por chat: ${orderDescription}` : '', typeof input.note === 'string' ? input.note.trim() : ''].filter(Boolean).join('\n').slice(0, 500);
        const context = await merchants.context(merchantId);
        return await capabilities.createCharge(merchantId, {
            customer: typeof input.customer === 'string' && input.customer.trim() ? input.customer.trim() : conversation.buyerName, concept,
            phone: typeof input.phone === 'string' ? input.phone.trim() : '', amountCents: input.amountCents, channel: 'chat',
            expiresInMinutes: [6, 15, 30, 60, 1440].includes(input.expiresInMinutes) ? input.expiresInMinutes : context.expiryMinutes,
            ...(note ? { note } : {}), ...(typeof input.guardianToken === 'string' ? { guardianToken: input.guardianToken } : {}),
        }, actorId, conversation.buyerUserId);
    }
    // El QR CoDi se intenta emitir de inmediato; si PEY no está disponible, el cliente puede generarlo desde el enlace del cobro.
    async function issueQr(merchantId, chargeId, conversation) {
        if (!payments.peyStatus().enabled) return;
        await payments.issueInstrument(merchantId, chargeId, { kind: 'qr' }).catch((error) => console.error('QR de pedido no emitido:', error.message));
        orders.bus.publish({ type: 'charge', conversationId: conversation.id, merchantId, buyerUserId: conversation.buyerUserId });
    }

    async function handle(req, res, path, user) {
        const method = req.method;
        if (path === '/api/chat/stream' && method === 'GET') { await stream(req, res, user); return true; }

        // ── Comprador ──
        if (path === '/api/account/conversations') {
            if (method === 'GET') {
                const list = await orders.forBuyer(user.id);
                json(res, 200, await Promise.all(list.map(async (item) => ({ ...item, merchantName: (await merchants.context(item.merchantId)).name }))));
                return true;
            }
            if (method === 'POST') {
                const input = await body(req);
                if (typeof input.slug !== 'string' || !input.slug) fail(400, 'Indica el comercio.');
                const merchant = await merchants.bySlug(input.slug);
                const conv = await orders.open(merchant.id, user);
                json(res, 201, { ...conv, merchantName: merchant.name });
                return true;
            }
        }
        // Directorio para iniciar un chat: tus comercios, los que ya te cobraron, los que ya tienen chat contigo, o búsqueda por nombre.
        if (path === '/api/account/merchants' && method === 'GET') {
            const query = (new URL(req.url, 'http://x').searchParams.get('q') ?? '').trim().slice(0, 60);
            const own = new Set((await identity.memberships(user.id)).map((item) => item.merchantId));
            const history = new Set((await payments.buyerCharges(user.id)).map((item) => item.merchantId));
            const chatting = new Map((await orders.forBuyer(user.id)).map((item) => [item.merchantId, item.id]));
            if (query && query.length < 2) { json(res, 200, []); return true; }
            const found = query ? await merchants.directory({ query, limit: 20 }) : await merchants.directory({ ids: [...own, ...history, ...chatting.keys()], limit: 50 });
            json(res, 200, found.map(({ id, name, slug }) => ({ name, slug, own: own.has(id), history: history.has(id), conversationId: chatting.get(id) ?? null })));
            return true;
        }
        const buyerConv = path.match(/^\/api\/account\/conversations\/([\w-]+)(?:\/(messages|orders))?(?:\/([\w-]+)\/(cancel))?$/);
        if (buyerConv) {
            const [, id, area, orderId, action] = buyerConv;
            const conv = await orders.conversation(id);
            if (conv.buyer_user_id !== user.id) fail(404, 'Conversación no encontrada.');
            if (!area && method === 'GET') { json(res, 200, await threadView(conv, 'buyer', afterParam(req))); return true; }
            if (area === 'messages' && method === 'POST') { sendLimit(user.id); json(res, 201, await orders.send(id, 'buyer', user.id, (await body(req)).text)); return true; }
            if (area === 'orders' && !orderId && method === 'POST') {
                sendLimit(user.id);
                const input = await body(req);
                json(res, 201, await transaction(db, async () => await orders.requestOrder(id, user.id, input.text)));
                return true;
            }
            if (area === 'orders' && action === 'cancel' && method === 'POST') { json(res, 200, await transaction(db, async () => await orders.cancel(id, user.id, orderId))); return true; }
        }

        // ── Comercio ──
        const merchantChat = path.match(/^\/api\/merchants\/([\w-]+)\/(conversations|orders)(?:\/([\w-]+))?(?:\/(messages|charges|approve|reject))?$/);
        if (merchantChat) {
            const [, merchantId, area, id, action] = merchantChat;
            await identity.requireMember(user.id, merchantId);
            if (area === 'conversations' && !id && method === 'GET') { json(res, 200, await orders.forMerchant(merchantId)); return true; }
            if (area === 'conversations' && id) {
                const conv = await orders.conversation(id);
                if (conv.merchant_id !== merchantId) fail(404, 'Conversación no encontrada.');
                if (!action && method === 'GET') { json(res, 200, await threadView(conv, 'merchant', afterParam(req))); return true; }
                if (action === 'messages' && method === 'POST') { sendLimit(user.id); json(res, 201, await orders.send(id, 'merchant', user.id, (await body(req)).text)); return true; }
                if (action === 'charges' && method === 'POST') {
                    const input = await body(req);
                    const view = { id: conv.id, buyerName: conv.buyer_name, buyerUserId: conv.buyer_user_id };
                    const charge = await createChatCharge(merchantId, user.id, view, input, null);
                    const created = await orders.directCharge(conv.id, user.id, { description: charge.concept, amountCents: input.amountCents, chargeId: charge.id });
                    await issueQr(merchantId, charge.id, view);
                    json(res, 201, created);
                    return true;
                }
            }
            if (area === 'orders' && id && action === 'approve' && method === 'POST') {
                const input = await body(req);
                const { order, conversation } = await orders.pendingOrder(merchantId, id);
                const charge = await createChatCharge(merchantId, user.id, conversation, input, order.description);
                let approved;
                try { approved = await orders.approved(merchantId, id, user.id, { amountCents: input.amountCents, chargeId: charge.id }); }
                catch (error) { await payments.cancel(merchantId, charge.id).catch(() => {}); throw error; }
                await issueQr(merchantId, charge.id, conversation);
                json(res, 200, approved);
                return true;
            }
            if (area === 'orders' && id && action === 'reject' && method === 'POST') {
                const input = await body(req);
                json(res, 200, await transaction(db, async () => await orders.reject(merchantId, id, user.id, input.reason)));
                return true;
            }
        }
        return false;
    }
    return { handle, orders };
}
