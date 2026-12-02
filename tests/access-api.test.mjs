import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication } from '../src/app/server/index.mjs';

const origin = 'http://127.0.0.1:5173';
const password = 'Una-Clave-Larga-123';
const chargeInput = { customer: 'Cliente', concept: 'Servicio', phone: '', amountCents: 10001, channel: 'counter', expiresInMinutes: 60 };
async function setup(filename = ':memory:') {
  const app = await createApplication({ filename, origin, connectionString: '' }); await new Promise((done) => app.server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  function client() {
    let cookie = '';
    return { get cookie() { return cookie; }, async call(path, method = 'GET', data, extra = {}) {
      const response = await fetch(`${base}${path}`, { method, headers: { Origin: origin, ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...extra }, body: data !== undefined ? JSON.stringify(data) : undefined });
      if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
      return { status: response.status, headers: response.headers, value: await response.json() };
    } };
  }
  return { ...app, client };
}
const register = async (client, email, name = 'Cuenta') => { const response = await client.call('/api/auth/register', 'POST', { name, email, password }); assert.equal(response.status, 201); return response.value.user; };
const merchant = async (client, name = 'Comercio') => { const response = await client.call('/api/merchants', 'POST', { name }); assert.equal(response.status, 201); return response.value.merchantId; };

test('registration, canonical emails, password hashing, login and server-side logout', async () => {
  const app = await setup(); try {
    const a = app.client(); await register(a, '  ANA@example.com ');
    const response = await a.call('/api/auth/session'); assert.equal(response.value.user.email, 'ana@example.com');
    assert.deepEqual(response.value.merchants, []); assert.equal(response.value.user.emailVerified, false);
    const row = await app.db.prepare('SELECT * FROM access_users').get(); assert.notEqual(row.password_hash, password); assert.equal(row.password_hash.length, 128);
    assert(!JSON.stringify(response.value).includes('password_hash'));
    const duplicate = await app.client().call('/api/auth/register', 'POST', { name: 'Otra', email: 'ANA@example.com', password }); assert.equal(duplicate.status, 409);
    assert.equal((await app.client().call('/api/auth/login', 'POST', { email: 'ana@example.com', password: 'incorrecta' })).status, 401);
    const login = await a.call('/api/auth/login', 'POST', { email: 'ana@example.com', password }); assert.equal(login.status, 200);
    assert.match(login.headers.get('set-cookie'), /HttpOnly/); assert.match(login.headers.get('set-cookie'), /SameSite=Lax/);
    const oldCookie = a.cookie; await a.call('/api/auth/logout', 'POST', {});
    assert.equal((await a.call('/api/auth/session')).value.user, null);
    assert.equal((await a.call('/api/account/charges', 'GET', undefined, { Cookie: oldCookie })).status, 401);
  } finally { await app.close(); }
});

test('several accounts and merchants remain isolated against altered IDs and write payloads', async () => {
  const app = await setup(); try {
    const a = app.client(); const b = app.client(); await register(a, 'a@example.com'); const bUser = await register(b, 'b@example.com');
    const a1 = await merchant(a, 'Uno'); const a2 = await merchant(a, 'Dos'); const b1 = await merchant(b, 'Tres');
    assert.equal((await a.call('/api/auth/session')).value.merchants.length, 2);
    const created = await a.call(`/api/merchants/${a1}/charges`, 'POST', { ...chargeInput, merchantId: b1, buyerUserId: bUser.id }); assert.equal(created.status, 201);
    assert.equal((await a.call(`/api/merchants/${a2}/payments`)).value.charges.length, 0);
    assert.equal((await b.call(`/api/merchants/${b1}/payments`)).value.charges.length, 0);
    assert.equal((await b.call('/api/account/charges')).value.length, 0);
    for (const area of ['payments', 'settings', 'sharing', 'context', 'members']) assert.equal((await b.call(`/api/merchants/${a1}/${area}`)).status, 403);
    assert.equal((await b.call(`/api/merchants/${a1}/charges`, 'POST', chargeInput)).status, 403);
    assert.equal((await b.call(`/api/merchants/${a1}/charges/${created.value.charge.id}/cancel`, 'POST', {})).status, 403);
    assert.equal((await b.call(`/api/merchants/${b1}/sharing`, 'POST', { chargeId: created.value.charge.id })).status, 404);
    assert.equal((await a.call(`/api/merchants/${a1}/charges`, 'POST', { ...chargeInput, channel: 'toString' })).status, 400);
  } finally { await app.close(); }
});

test('invitations are scoped, single-use, expiring and roles are enforced after revocation', async () => {
  const app = await setup(); try {
    const owner = app.client(); const collaborator = app.client(); const wrong = app.client();
    await register(owner, 'owner@example.com'); const person = await register(collaborator, 'person@example.com'); await register(wrong, 'wrong@example.com');
    const id = await merchant(owner);
    const invite = await owner.call(`/api/merchants/${id}/invitations`, 'POST', { email: person.email, role: 'operator' }); assert.equal(invite.status, 201);
    assert.equal((await wrong.call('/api/invitations/accept', 'POST', { token: invite.value.token })).status, 403);
    assert.equal((await collaborator.call('/api/invitations/accept', 'POST', { token: invite.value.token, role: 'owner' })).status, 200);
    assert.equal((await collaborator.call('/api/auth/session')).value.merchants[0].role, 'operator');
    assert.equal((await collaborator.call('/api/invitations/accept', 'POST', { token: invite.value.token })).status, 403);
    assert.equal((await collaborator.call(`/api/merchants/${id}/settings`)).status, 403);
    assert.equal((await collaborator.call(`/api/merchants/${id}/invitations`, 'POST', { email: 'x@example.com', role: 'admin' })).status, 403);
    const created = await collaborator.call(`/api/merchants/${id}/charges`, 'POST', chargeInput); assert.equal(created.status, 201);
    assert.equal((await collaborator.call(`/api/merchants/${id}/charges/${created.value.charge.id}/cancel`, 'POST', {})).status, 403);
    const pending = await owner.call(`/api/merchants/${id}/invitations`, 'POST', { email: person.email, role: 'admin' });
    await owner.call(`/api/merchants/${id}/members/${person.id}`, 'DELETE', {});
    assert.equal((await collaborator.call(`/api/merchants/${id}/payments`)).status, 403);
    assert.equal((await collaborator.call('/api/invitations/accept', 'POST', { token: pending.value.token })).status, 403);
    const administrator = await owner.call(`/api/merchants/${id}/invitations`, 'POST', { email: person.email, role: 'admin' });
    assert.equal((await collaborator.call('/api/invitations/accept', 'POST', { token: administrator.value.token })).status, 200);
    assert.equal((await collaborator.call(`/api/merchants/${id}/settings`)).status, 200);
    assert.equal((await collaborator.call(`/api/merchants/${id}/members`)).status, 403);
    const expired = await owner.call(`/api/merchants/${id}/invitations`, 'POST', { email: person.email, role: 'admin' });
    await app.db.prepare('UPDATE access_invitations SET expires_at=0 WHERE accepted_at IS NULL').run();
    assert.equal((await collaborator.call('/api/invitations/accept', 'POST', { token: expired.value.token })).status, 403);
  } finally { await app.close(); }
});

test('public requests synchronize across sessions and buyer history uses authenticated identity only', async () => {
  const app = await setup(); try {
    const owner = app.client(); const buyer = app.client(); const other = app.client(); await register(owner, 'owner@example.com'); await register(buyer, 'buyer@example.com'); const otherUser = await register(other, 'other@example.com');
    const id = await merchant(owner); const settings = (await owner.call(`/api/merchants/${id}/settings`)).value;
    const created = await buyer.call(`/api/public/business/${settings.slug}`, 'POST', { ...chargeInput, channel: 'counter', buyerUserId: otherUser.id }); assert.equal(created.status, 201);
    const list = (await owner.call(`/api/merchants/${id}/payments`)).value; assert.equal(list.charges.length, 1); assert.equal(list.charges[0].channel, 'business-qr');
    const publicView = (await app.client().call(`/api/public/charges/${created.value.token}`)).value;
    assert.equal(publicView.charge.amountCents, chargeInput.amountCents); assert(!('phone' in publicView.charge)); assert(!('clabe' in publicView));
    assert.equal((await buyer.call('/api/account/charges')).value.length, 1); assert.equal((await other.call('/api/account/charges')).value.length, 0);
    await app.client().call(`/api/public/business/${settings.slug}`, 'POST', chargeInput);
    assert.equal((await buyer.call('/api/account/charges')).value.length, 1);
    assert.notEqual((await app.client().call(`/api/public/charges/${list.charges[0].id}`)).status, 200);
  } finally { await app.close(); }
});

test('personal movements only include payments on the signed-in buyer requests', async () => {
  const app = await setup(); try {
    const owner = app.client(); const buyer = app.client(); const other = app.client();
    await register(owner, 'owner@example.com'); await register(buyer, 'buyer@example.com'); const otherUser = await register(other, 'other@example.com');
    const merchantId = await merchant(owner); const secondMerchant = await merchant(owner, 'Segundo');
    const settings = (await owner.call(`/api/merchants/${merchantId}/settings`)).value;
    const own = await buyer.call(`/api/public/business/${settings.slug}`, 'POST', chargeInput);
    const foreign = await other.call(`/api/public/business/${settings.slug}`, 'POST', chargeInput);
    const ownCharge = (await app.client().call(`/api/public/charges/${own.value.token}`)).value.charge;
    const foreignCharge = (await app.client().call(`/api/public/charges/${foreign.value.token}`)).value.charge;
    for (const [id, chargeId, merchant, amount] of [['own', ownCharge.id, merchantId, 5000], ['other', foreignCharge.id, merchantId, 10001], ['inconsistent', ownCharge.id, secondMerchant, 1]]) {
      const movement = { id, chargeId, amountCents: amount, receivedAt: new Date().toISOString(), providerReference: `TXN-${id}`, method: 'CoDi QR' };
      await app.db.prepare('INSERT INTO payment_movements VALUES (?,?,?,?)').run(id, merchant, chargeId, JSON.stringify(movement));
    }
    const result = await buyer.call(`/api/account/movements?userId=${otherUser.id}&merchantId=${secondMerchant}`);
    assert.equal(result.status, 200); assert.equal(result.value.length, 1); assert.equal(result.value[0].movement.id, 'own');
    assert.equal(result.value[0].merchantId, merchantId); assert.equal(result.value[0].charge.id, ownCharge.id);
    assert.equal(result.value[0].timeZone, settings.timeZone); assert(!('settings' in result.value[0]));
    assert.equal((await other.call('/api/account/movements')).value[0].movement.id, 'other');
    assert.deepEqual((await owner.call('/api/account/movements')).value, []);
    assert.equal((await app.client().call('/api/account/movements')).status, 401);
  } finally { await app.close(); }
});

test('cross-origin writes and expired sessions cannot access private resources', async () => {
  const app = await setup(); try {
    const client = app.client(); await register(client, 'a@example.com'); const id = await merchant(client);
    assert.equal((await client.call(`/api/merchants/${id}/charges`, 'POST', chargeInput, { Origin: 'https://external.invalid' })).status, 403);
    assert.equal((await client.call('/api/merchants', 'POST', { name: 'Otro' }, { Origin: '' })).status, 403);
    await app.db.prepare('UPDATE access_sessions SET expires_at=0').run();
    assert.equal((await client.call(`/api/merchants/${id}/payments`)).status, 401);
    assert.equal((await client.call('/api/auth/session')).value.user, null);
  } finally { await app.close(); }
});

test('accounts and commerce records survive a server restart without browser storage', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'paysafe-access-')); const filename = join(directory, 'accounts.sqlite'); let app;
  try {
    app = await setup(filename); const client = app.client(); await register(client, 'persist@example.com'); const id = await merchant(client);
    await client.call(`/api/merchants/${id}/charges`, 'POST', chargeInput); await app.close();
    app = await setup(filename); const restored = app.client(); assert.equal((await restored.call('/api/auth/login', 'POST', { email: 'persist@example.com', password })).status, 200);
    assert.equal((await restored.call(`/api/merchants/${id}/payments`)).value.charges.length, 1);
  } finally { if (app?.server.listening) await app.close(); rmSync(directory, { recursive: true, force: true }); }
});
