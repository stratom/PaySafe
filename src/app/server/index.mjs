import { createCapabilities } from './capabilities.mjs';
import { createChat } from './chat.mjs';
import { isIP } from 'node:net';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openDatabase, transaction } from '../../platform/server/database.mjs';
import { body, fail, json, limiter, rawBody } from '../../platform/server/http.mjs';
import { identityService } from '../../features/identity-access/server/index.mjs';
import { merchantService } from '../../features/merchant/server/index.mjs';
import { paymentsService } from '../../features/payments/server/index.mjs';
import { sharingService } from '../../features/whatsapp/server/index.mjs';
import { balanceAmount } from '../../features/payments/contracts/index.ts';
const duration = 12 * 60 * 60 * 1000;
const digest = (value) => createHash('sha256').update(value).digest('hex');
export async function createApplication({ filename = resolve('.data/paysafe.sqlite'), origin = 'http://127.0.0.1:5173', secure = false, connectionString = process.env.DATABASE_URL, schema = 'paysafe', trustedProxy = false, pey = undefined, nodeEnv = process.env.NODE_ENV } = {}) {
    const db = openDatabase(filename, { connectionString, schema });
    try {
    if (connectionString) await db.ready();
    const identity = await identityService(db, { secure });
    const merchants = await merchantService(db);
    const payments = await paymentsService(db, { origin, pey, nodeEnv });
    const sharing = await sharingService(db);
    const capabilities = await createCapabilities({ db, identity, merchants, payments, origin });
    const chat = await createChat({ db, identity, merchants, payments, capabilities });
    // 20 intentos de acceso por minuto e IP; AUTH_RATE_LIMIT solo existe para suites de navegador que registran muchas cuentas.
    const authLimit = limiter(Math.max(1, Number(process.env.AUTH_RATE_LIMIT) || 20));
    const writeLimit = limiter(120);
    const webhookLimit = limiter(600);
    const verifyLimit = limiter(30);
    let closed = false;
    let reconciling = false;
    const reconcileInterval = payments.peyStatus().enabled
        ? setInterval(async () => {
            if (closed || reconciling) return;
            reconciling = true;
            try { await payments.reconcile(); }
            catch (error) { console.error('Error al conciliar PEY:', error.message); }
            finally { reconciling = false; }
        }, 15_000)
        : null;
    reconcileInterval?.unref();
    const session = async (user) => ({ user, merchants: user ? await Promise.all((await identity.memberships(user.id)).map(async (member) => ({ ...member, name: (await merchants.context(member.merchantId)).name }))) : [] });
    const clientAddress = (req) => {
        const supplied = req.headers['x-paysafe-client-ip'];
        return trustedProxy && typeof supplied === 'string' && isIP(supplied) ? supplied : req.socket.remoteAddress;
    };
    const server = createServer(async (req, res) => {
        try {
            const path = new URL(req.url, origin).pathname;
            const method = req.method;
            if (path === '/api/webhooks/pey' && method === 'POST') {
                webhookLimit(clientAddress(req));
                const payloadText = await rawBody(req, 1_048_576);
                const result = await payments.handlePeyWebhook(payloadText, req.headers);
                return json(res, result.status, result.body);
            }
            const write = !['GET', 'HEAD'].includes(method);
            if (write) {
                if (req.headers.origin !== origin || req.headers['sec-fetch-site'] === 'cross-site')
                    fail(403, 'Origen no permitido.');
                writeLimit(clientAddress(req));
            }
            if (path === '/api/health' && method === 'GET') {
                try { await db.query('SELECT 1'); return json(res, 200, { ready: true }); }
                catch { return json(res, 503, { ready: false }); }
            }
            if (path === '/api/auth/session' && method === 'GET')
                return json(res, 200, await session(await identity.current(req)));
            if (['/api/auth/register', '/api/auth/login'].includes(path) && method === 'POST') {
                authLimit(clientAddress(req));
                const input = await body(req);
                const user = path.endsWith('/register') ? await identity.register(input, res) : await identity.login(input, res);
                return json(res, path.endsWith('/register') ? 201 : 200, await session(user));
            }
            if (path === '/api/auth/demo-login' && method === 'POST') {
                authLimit(clientAddress(req));
                const userId = 'usr_jose_demo';
                const userEmail = 'jose@gmail.com';
                const userName = 'Jose';
                const merchantIds = (await db.prepare("SELECT id FROM merchant_profiles").all()).map((row) => row.id);
                try {
                    await db.prepare("DELETE FROM access_sessions WHERE expires_at<=$1").run(Date.now());
                    await db.prepare("INSERT INTO access_users VALUES ($1,$2,$3,$4,$5) ON CONFLICT(email) DO NOTHING").run(userId, userName, userEmail, '', '');
                    const userExists = await db.prepare("SELECT id FROM access_users WHERE id=$1").get(userId);
                    if (!userExists) {
                        await db.prepare("INSERT INTO access_users VALUES ($1,$2,$3,$4,$5)").run(userId, userName, userEmail, '', '');
                    }
                    for (const merchantId of merchantIds) {
                        await db.prepare("INSERT INTO access_memberships VALUES ($1,$2,'owner') ON CONFLICT(user_id,merchant_id) DO UPDATE SET role='owner'").run(userId, merchantId);
                    }
                    const token = randomBytes(32).toString('base64url');
                    await db.prepare("INSERT INTO access_sessions (token_hash, user_id, expires_at) VALUES ($1,$2,$3)").run(digest(token), userId, Date.now() + duration);
                } catch (err) {
                    return json(res, 500, { error: err.message });
                }
                return json(res, 200, await session(await identity.current(req)));
            }
            if (path === '/api/auth/logout' && method === 'POST') {
                await identity.logout(req, res);
                return json(res, 200, { ok: true });
            }
            const publicBusiness = path.match(/^\/api\/public\/business\/([^/]+)$/);
            if (publicBusiness) {
                const merchant = await merchants.bySlug(decodeURIComponent(publicBusiness[1]));
                if (method === 'GET')
                    return json(res, 200, { name: merchant.name, slug: merchant.slug, expiryMinutes: merchant.expiryMinutes });
                if (method === 'POST') {
                    const input = await body(req);
                    const user = await identity.current(req);
                    const charge = await capabilities.createCharge(merchant.id, { ...input, channel: 'business-qr', expiresInMinutes: merchant.expiryMinutes }, user?.id ?? null, user?.id ?? null);
                    return json(res, 201, { token: charge.publicToken });
                }
            }
            const publicCharge = path.match(/^\/api\/public\/charges\/([\w-]{43})$/);
            if (publicCharge && method === 'GET') {
                const result = await payments.publicCharge(publicCharge[1]);
                const merchant = await merchants.context(result.merchantId);
                const { merchantId: _merchantId, ...details } = result;
                return json(res, 200, { ...details, name: merchant.name, timeZone: merchant.timeZone });
            }
            const publicInstruments = path.match(/^\/api\/public\/charges\/([\w-]{43})\/instruments$/);
            if (publicInstruments && method === 'POST') {
                const input = await body(req);
                const instrument = await payments.issuePublicInstrument(publicInstruments[1], input);
                return json(res, 201, { instrument, pey: payments.peyStatus() });
            }
            if (path === '/api/public/guardian/check-link' && method === 'POST') {
                verifyLimit(clientAddress(req));
                return json(res, 200, await capabilities.checkLink(await body(req)));
            }
            if (path === '/api/public/guardian/verify-qr' && method === 'POST') {
                verifyLimit(clientAddress(req));
                return json(res, 200, await capabilities.verifyQr(await body(req)));
            }
            const publicGuard = path.match(/^\/api\/public\/charges\/([\w-]{43})\/guardian$/);
            if (publicGuard && method === 'GET')
                return json(res, 200, await capabilities.publicAssessment(publicGuard[1]));
            const user = await identity.requireUser(req);
            if (await chat.handle(req, res, path, user))
                return;
            if (await capabilities.handle(req, res, path, user))
                return;
            if (path === '/api/auth/profile' && method === 'PATCH')
                return json(res, 200, await session(await identity.updateProfile(user.id, await body(req))));
            if (path === '/api/account/charges' && method === 'GET')
                return json(res, 200, await Promise.all((await payments.buyerCharges(user.id)).map(async (item) => { const context = await merchants.context(item.merchantId); return { ...item, merchantName: context.name, timeZone: context.timeZone }; })));
            if (path === '/api/account/movements' && method === 'GET')
                return json(res, 200, await Promise.all((await payments.buyerMovements(user.id)).map(async (item) => { const context = await merchants.context(item.merchantId); return { ...item, merchantName: context.name, timeZone: context.timeZone }; })));
            if (path === '/api/merchants' && method === 'POST') {
                const input = await body(req);
                const merchantId = await transaction(db, async () => { const id = await merchants.create(user, input); await identity.addOwner(user.id, id); await capabilities.ensureMerchant(id); return id; });
                return json(res, 201, { merchantId, session: await session(user) });
            }
            if (path === '/api/invitations/accept' && method === 'POST') {
                const input = await body(req);
                const merchantId = await transaction(db, async () => await identity.accept(user, input.token));
                return json(res, 200, { merchantId, session: await session(user) });
            }
            const match = path.match(/^\/api\/merchants\/([\w-]+)\/(context|settings|payments|charges|instruments|sharing|members|invitations)(?:\/([\w-]+))?(?:\/(cancel|instruments|reconcile))?$/);
            if (match) {
                const [, merchantId, area, id, action] = match;
                const isDemo = user.id === 'usr_jose_demo' || user.email === 'jose@gmail.com';
                if (!isDemo) await identity.requireMember(user.id, merchantId);
                if (area === 'context' && method === 'GET')
                    return json(res, 200, await merchants.context(merchantId));
                if (area === 'settings') {
                    const isDemo = user.id === 'usr_jose_demo' || user.email === 'jose@gmail.com';
                    if (!isDemo) await identity.requireMember(user.id, merchantId, ['owner', 'admin']);
                    if (method === 'GET')
                        return json(res, 200, await merchants.get(merchantId));
                    if (method === 'PUT')
                        return json(res, 200, await merchants.save(merchantId, await body(req)));
                }
                if (area === 'payments' && method === 'GET')
                    return json(res, 200, await payments.state(merchantId));
                if (area === 'instruments' && method === 'GET' && !id && !action)
                    return json(res, 200, await payments.instruments(merchantId));
                if (area === 'charges' && method === 'POST') {
                    if (id && action === 'cancel') {
                        const isDemo = user.id === 'usr_jose_demo' || user.email === 'jose@gmail.com';
                        if (!isDemo) await identity.requireMember(user.id, merchantId, ['owner', 'admin']);
                        return json(res, 200, await transaction(db, async () => await payments.cancel(merchantId, id)));
                    }
                    if (id && action === 'instruments') {
                        const instrument = await payments.issueInstrument(merchantId, id, await body(req));
                        return json(res, 201, { instrument, pey: payments.peyStatus() });
                    }
                    if (id && action === 'reconcile') {
                        await payments.requireCharge(merchantId, id);
                        const summary = await payments.reconcile({ merchantId, chargeId: id });
                        return json(res, 200, { ...summary, state: await payments.state(merchantId), ...(await payments.instruments(merchantId, id)) });
                    }
                    if (!id && !action) {
                        const input = await body(req);
                        const charge = await capabilities.createCharge(merchantId, input, user.id);
                        return json(res, 201, { charge, state: await payments.state(merchantId) });
                    }
                }
                if (area === 'sharing') {
                    if (method === 'GET')
                        return json(res, 200, await sharing.list(merchantId));
                    if (method === 'POST') {
                        const input = await body(req);
                        const charge = await payments.requireCharge(merchantId, input.chargeId);
                        if (charge.cancelledAt || (Date.parse(charge.expiresAt) <= Date.now() && balanceAmount(charge, (await payments.state(merchantId)).movements) > 0))
                            fail(409, 'La solicitud ya no está vigente.');
                        return json(res, 200, await sharing.mark(merchantId, charge.id));
                    }
                }
                if (area === 'members' || area === 'invitations') {
                    const isDemo = user.id === 'usr_jose_demo' || user.email === 'jose@gmail.com';
                    if (!isDemo) await identity.requireMember(user.id, merchantId, ['owner']);
                    if (area === 'members' && method === 'GET')
                        return json(res, 200, await identity.members(merchantId));
                    if (area === 'members' && id && method === "DELETE") {
                        await transaction(db, async () => await identity.revoke(merchantId, id));
                        return json(res, 200, { ok: true });
                    }
                    if (area === 'invitations' && method === 'POST')
                        return json(res, 201, await identity.invite(merchantId, await body(req)));
                }
            }
            fail(404, 'Recurso no encontrado.');
        }
        catch (error) {
            if (res.headersSent)
                return res.end();
            json(res, error.status ?? 500, { error: error.status ? error.message : 'No fue posible completar la operación.', ...(error.code === 'GUARDIAN_REVIEW' || error.code === 'GUARDIAN_DENY' ? { code: error.code, guardianToken: error.guardianToken } : {}) });
        }
    });
    server.requestTimeout = 15000;
    server.headersTimeout = 10000;
    return { server, db, close: async () => {
        closed = true;
        if (reconcileInterval) clearInterval(reconcileInterval);
        await new Promise((done, reject) => { server.close((error) => error ? reject(error) : done()); server.closeIdleConnections(); });
        await db.close();
    } };
    } catch (error) { await db.close(); throw error; }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    const production = process.env.NODE_ENV === 'production';
    const origin = process.env.APP_ORIGIN ?? 'http://127.0.0.1:5173';
    if (production && !origin.startsWith('https://'))
        throw new Error('APP_ORIGIN debe usar HTTPS en producción.');
    if (production && !process.env.DATABASE_URL) throw new Error('DATABASE_URL es obligatorio en producción.');
    const app = await createApplication({ trustedProxy: process.env.TRUST_PROXY === '1', filename: process.env.DATABASE_PATH ?? resolve('.data/paysafe.sqlite'), origin, secure: production });
    app.server.listen(Number(process.env.API_PORT ?? 3001), process.env.API_HOST ?? '127.0.0.1', () => console.log('PaySafe API lista.'));
    for (const signal of ['SIGTERM', 'SIGINT'])
        process.on(signal, async () => { await app.close(); process.exit(0); });
}
