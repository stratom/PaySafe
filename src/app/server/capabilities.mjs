import { guardianService, failedAttempts } from '../../features/fraud-shield/server/index.mjs';
import { schedulingService } from '../../features/scheduling/server/index.mjs';
import { classifyLink, isCodiPayload, qrDecision, unknownQr, notCodiQr, unavailableQr } from '../../features/fraud-shield/contracts/index.ts';
import { balanceAmount, chargeStatus, paidAmount } from '../../features/payments/contracts/index.ts';
import { transaction } from '../../platform/server/database.mjs';
import { body, fail, json } from '../../platform/server/http.mjs';
export async function createCapabilities({ db, identity, merchants, payments, origin, initialize = true }) {
    const guardian = await guardianService(db);
    const calendar = await schedulingService(db);
    for (const id of initialize ? await merchants.ids() : [])
        await transaction(db, async () => await calendar.ensurePrimary(id));
    const chargeView = (charge, movements) => ({ ...charge, paidCents: paidAmount(charge, movements) });
    async function linkAssessment(value) {
        const classified = classifyLink(value, origin);
        if (classified.result)
            return classified.result;
        try {
            if (classified.path.startsWith('/pay/')) {
                const result = await payments.publicCharge(classified.path.slice(5));
                const merchant = await merchants.context(result.merchantId);
                const expired = Date.parse(result.charge.expiresAt) <= Date.now() && result.balanceCents > 0;
                const warning = result.status === 'cancelled' || expired;
                return { decision: warning ? 'warning' : 'recognized', merchantName: merchant.name, title: warning ? 'Solicitud sin vigencia para cobrar' : 'Solicitud reconocida en PaySafe', reasons: [result.status === 'cancelled' ? 'La solicitud está cancelada.' : expired ? 'La solicitud venció y conserva saldo pendiente.' : 'El token corresponde a una solicitud registrada en este servicio.', 'La vinculación y titularidad bancaria no están verificadas por esta comprobación.'] };
            }
            const merchant = await merchants.bySlug(classified.path.slice('/business/'.length));
            return { decision: 'recognized', title: 'Página de comercio reconocida', merchantName: merchant.name, reasons: ['La página pertenece a un comercio registrado en este servicio.', 'Esto no certifica identidad bancaria, reputación o ausencia de fraude.'] };
        }
        catch (error) {
            if (error.status !== 404)
                throw error;
            return { decision: 'warning', title: 'No se encontró el destino del enlace', reasons: ['La dirección tiene formato de PaySafe, pero no corresponde a un registro disponible. Solicita el enlace correcto al comercio.'] };
        }
    }
    async function decorate(event, userId = null) {
        let chargeSummary = null;
        if (event.chargeId && (!userId || await payments.buyerOf(event.merchantId, event.chargeId) === userId)) {
            const state = await payments.state(event.merchantId);
            const charge = state.charges.find((item) => item.id === event.chargeId);
            if (charge)
                chargeSummary = { reference: charge.reference, amountCents: charge.amountCents, balanceCents: balanceAmount(charge, state.movements), status: chargeStatus(charge, state.movements) };
        }
        return { ...event, merchantName: (await merchants.context(event.merchantId)).name, chargeSummary, ...(userId ? { notes: '' } : {}) };
    }
    async function personalCalendar(user) {
        const events = await calendar.personal(user.id);
        const ids = [...new Set([...(await payments.buyerCharges(user.id)).map((item) => item.merchantId), ...(await identity.memberships(user.id)).map((item) => item.merchantId), ...events.map((item) => item.merchantId)])];
        return { appointments: await Promise.all(events.map(async (event) => await decorate(event, user.id))), merchants: (await Promise.all(ids.map(async (id) => ({ id, ...await merchants.context(id), resources: await calendar.resources(id) })))).map(({ id, name, timeZone, resources }) => ({ id, name, timeZone, resources })), buyers: [], charges: (await payments.buyerCharges(user.id)).map(({ charge, merchantId }) => ({ id: charge.id, reference: charge.reference, customer: charge.customer, merchantId })) };
    }
    async function verifyCharge(merchantId, chargeId, buyerId) {
        if (!chargeId)
            return buyerId || null;
        await payments.requireCharge(merchantId, chargeId);
        const assigned = await payments.buyerOf(merchantId, chargeId);
        if (buyerId && assigned !== buyerId)
            fail(400, 'El cobro no pertenece a la cuenta seleccionada.');
        return buyerId || assigned || null;
    }
    const codeFailures = failedAttempts(5, 15 * 60_000);
    // Verificar QR (Guardián fase 2): solo lectura, coincidencia exacta y respuesta idéntica para
    // "referencia inexistente" y "código incorrecto".
    async function verifyQr(input) {
        if (!input || typeof input !== 'object' || Array.isArray(input))
            fail(400, 'Envía el QR o la referencia y el código.');
        const byQr = typeof input.qr === 'string';
        if (!byQr && (typeof input.reference !== 'string' || typeof input.code !== 'string'))
            fail(400, 'Envía el QR o la referencia y el código.');
        if (byQr) {
            const text = input.qr.trim();
            if (!text || text.length > 4096) fail(400, 'Pega el contenido completo del QR.');
            if (!isCodiPayload(text)) return notCodiQr;
        }
        const attemptKey = byQr ? '' : input.reference.trim().toUpperCase().replace(/\s+/g, '').slice(0, 24);
        if (!byQr && codeFailures.blocked(attemptKey))
            fail(429, 'Demasiados intentos con esta referencia. Espera 15 minutos.');
        try {
            const found = await payments.lookupQr(byQr ? { qr: input.qr } : { reference: input.reference, code: input.code });
            if (!found) {
                if (!byQr) codeFailures.fail(attemptKey);
                return unknownQr;
            }
            const merchant = await merchants.context(found.merchantId);
            return qrDecision(found, merchant.name);
        } catch (error) {
            console.error('Guardián: no se pudo verificar un QR:', error.message);
            return unavailableQr;
        }
    }
    async function checkLink(input) {
        if (typeof input?.url !== 'string' || !input.url.trim() || input.url.length > 2048)
            fail(400, 'Pega un enlace de hasta 2,048 caracteres.');
        return await linkAssessment(input.url.trim());
    }
    return {
        verifyQr,
        checkLink,
        ensureMerchant: async (id) => await calendar.ensurePrimary(id),
        publicAssessment: async (token) => await linkAssessment(`${origin}/pay/${token}`),
        async createCharge(merchantId, input, userId = null, buyerId = null) {
            await payments.validate(input);
            const result = await transaction(db, async () => {
                await db.lock('merchant:' + merchantId);
                const configuration = await guardian.rules(merchantId);
                const since = Date.now() - configuration.windowMinutes * 60000;
                const count = (await payments.state(merchantId)).charges.filter((item) => Date.parse(item.createdAt) >= since).length;
                const decision = await guardian.authorize(merchantId, userId, input, count);
                return decision.allowed ? { charge: await payments.create(merchantId, input, buyerId) } : { decision };
            });
            if (result.decision)
                throw Object.assign(new Error(result.decision.message), { status: result.decision.denied ? 422 : 409, code: result.decision.denied ? 'GUARDIAN_DENY' : 'GUARDIAN_REVIEW', guardianToken: result.decision.token });
            return result.charge;
        },
        async handle(req, res, path, user) {
            const method = req.method;
            if (path === '/api/account/guardian' && method === 'GET') {
                const owned = await payments.buyerCharges(user.id);
                const grouped = new Map();
                for (const item of owned) {
                    if (!grouped.has(item.merchantId))
                        grouped.set(item.merchantId, []);
                    grouped.get(item.merchantId).push(item);
                }
                const alerts = [];
                for (const [id, items] of grouped) {
                    const state = await payments.state(id);
                    const dashboard = await guardian.dashboard(id, items.map((item) => chargeView(item.charge, state.movements)));
                    alerts.push(...await Promise.all(dashboard.alerts.map(async (alert) => ({ ...alert, merchantId: id, merchantName: (await merchants.context(id)).name }))));
                }
                json(res, 200, { rules: null, alerts, totalChecked: owned.length, audit: [] });
                return true;
            }
            if (path === '/api/account/guardian/check-link' && method === 'POST') {
                const input = await body(req);
                if (typeof input.url !== 'string' || input.url.length > 2048)
                    fail(400, 'Pega un enlace de hasta 2,048 caracteres.');
                json(res, 200, await linkAssessment(input.url.trim()));
                return true;
            }
            const guard = path.match(/^\/api\/merchants\/([\w-]+)\/guardian(?:\/(rules|review|check-link))?$/);
            if (guard) {
                const [, merchantId, action] = guard;
                const member = await identity.requireMember(user.id, merchantId);
                const configure = ['owner', 'admin'].includes(member.role);
                if (!action && method === 'GET') {
                    const state = await payments.state(merchantId);
                    json(res, 200, await guardian.dashboard(merchantId, state.charges.map((charge) => chargeView(charge, state.movements)), configure));
                    return true;
                }
                if (action === 'check-link' && method === 'POST') {
                    const input = await body(req);
                    if (typeof input.url !== 'string' || input.url.length > 2048)
                        fail(400, 'Pega un enlace válido.');
                    json(res, 200, await linkAssessment(input.url.trim()));
                    return true;
                }
                await identity.requireMember(user.id, merchantId, ['owner', 'admin']);
                if (action === 'rules' && method === 'PUT') {
                    const input = await body(req);
                    json(res, 200, await transaction(db, async () => await guardian.saveRules(merchantId, user.id, input)));
                    return true;
                }
                if (action === 'review' && method === 'POST') {
                    const input = await body(req);
                    const state = await payments.state(merchantId);
                    const charge = await payments.requireCharge(merchantId, input.chargeId);
                    json(res, 200, await transaction(db, async () => await guardian.review(merchantId, user.id, chargeView(charge, state.movements), input)));
                    return true;
                }
            }
            if (path === '/api/account/calendar' && method === 'GET') {
                json(res, 200, await personalCalendar(user));
                return true;
            }
            if (path === '/api/account/calendar' && method === 'POST') {
                const input = await body(req);
                const options = await personalCalendar(user);
                if (!options.merchants.some((item) => item.id === input.merchantId))
                    fail(403, 'Selecciona un comercio vinculado a tu cuenta.');
                await verifyCharge(input.merchantId, input.chargeId, user.id);
                const prepared = { ...input, buyerId: user.id, kind: 'appointment', status: 'pending', notes: '', customer: typeof input.customer === 'string' && input.customer.trim() ? input.customer : user.name };
                json(res, 201, await transaction(db, async () => await calendar.create(input.merchantId, prepared, (await merchants.context(input.merchantId)).timeZone)));
                return true;
            }
            const personalHistory = path.match(/^\/api\/account\/calendar\/appointments\/([\w-]+)\/history$/);
            if (personalHistory && method === 'GET') {
                const event = (await calendar.personal(user.id)).find((item) => item.id === personalHistory[1]);
                if (!event)
                    fail(404, 'Cita no encontrada.');
                json(res, 200, await calendar.history(event.merchantId, event.id));
                return true;
            }
            const merchantHistory = path.match(/^\/api\/merchants\/([\w-]+)\/calendar\/appointments\/([\w-]+)\/history$/);
            if (merchantHistory && method === 'GET') {
                await identity.requireMember(user.id, merchantHistory[1]);
                json(res, 200, await calendar.history(merchantHistory[1], merchantHistory[2]));
                return true;
            }
            const personalUpdate = path.match(/^\/api\/account\/calendar\/appointments\/([\w-]+)$/);
            if (personalUpdate && method === 'PATCH') {
                const event = (await calendar.personal(user.id)).find((item) => item.id === personalUpdate[1]);
                if (!event)
                    fail(404, 'Cita no encontrada.');
                const input = await body(req);
                json(res, 200, await decorate(await transaction(db, async () => await calendar.update(event.merchantId, event.id, { version: input.version, status: input.status, startLocal: input.startLocal, durationMinutes: input.durationMinutes }, user.id)), user.id));
                return true;
            }
            const agenda = path.match(/^\/api\/merchants\/([\w-]+)\/calendar(?:\/(resources|appointments)(?:\/([\w-]+))?)?$/);
            if (agenda) {
                const [, merchantId, action, id] = agenda;
                await identity.requireMember(user.id, merchantId);
                if (!action && method === 'GET') {
                    json(res, 200, { appointments: await Promise.all((await calendar.list(merchantId)).map(async (event) => await decorate(event))), merchants: [{ id: merchantId, ...await merchants.context(merchantId), resources: await calendar.resources(merchantId) }], buyers: await identity.publicUsers([...await payments.buyerIds(merchantId), user.id]), charges: (await payments.state(merchantId)).charges.map((charge) => ({ id: charge.id, reference: charge.reference, customer: charge.customer, merchantId })) });
                    return true;
                }
                if (!action && method === 'POST') {
                    const input = await body(req);
                    if (input.kind === 'block')
                        await identity.requireMember(user.id, merchantId, ['owner', 'admin']);
                    if (input.buyerId && !new Set([...await payments.buyerIds(merchantId), user.id]).has(input.buyerId))
                        fail(400, 'Selecciona una cuenta vinculada al comercio.');
                    input.buyerId = input.kind === 'block' ? null : await verifyCharge(merchantId, input.chargeId, input.buyerId);
                    json(res, 201, await transaction(db, async () => await calendar.create(merchantId, input, (await merchants.context(merchantId)).timeZone)));
                    return true;
                }
                if (action === 'resources' && method === 'POST') {
                    await identity.requireMember(user.id, merchantId, ['owner', 'admin']);
                    const input = await body(req);
                    json(res, 201, await transaction(db, async () => await calendar.resource(merchantId, input)));
                    return true;
                }
                if (action === 'appointments' && id && method === 'PATCH') {
                    const previous = await calendar.get(merchantId, id);
                    if (previous.kind === 'block')
                        await identity.requireMember(user.id, merchantId, ['owner', 'admin']);
                    const input = await body(req);
                    json(res, 200, await transaction(db, async () => await calendar.update(merchantId, id, input)));
                    return true;
                }
            }
            return false;
        },
    };
}
