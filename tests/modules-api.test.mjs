import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApplication } from '../src/app/server/index.mjs';
import { addDateDays, localDateTime } from '../src/platform/time.ts';
const origin = 'http://127.0.0.1:5173';
const input = { customer: 'Cliente', concept: 'Servicio', phone: '', amountCents: 10001, channel: 'counter', expiresInMinutes: 60 };
const nextDay = (days = 1) => addDateDays(localDateTime(Date.now(), 'America/Mexico_City').slice(0, 10), days);
async function setup() {
  const app = await createApplication({ filename: ':memory:', origin, connectionString: '' }); await new Promise((done) => app.server.listen(0, '127.0.0.1', done)); const base = `http://127.0.0.1:${app.server.address().port}`;
  function client() { let cookie = ''; return { async call(path, method = 'GET', data) { const response = await fetch(base + path, { method, headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...(data === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: data === undefined ? undefined : JSON.stringify(data) }); if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0]; return { status: response.status, value: await response.json() }; } }; }
  async function account(email, name = 'Cuenta') { const c = client(); const result = await c.call('/api/auth/register', 'POST', { name, email, password: 'Una-Clave-Larga-123' }); assert.equal(result.status, 201); return { ...c, user: result.value.user }; }
  async function merchant(owner) { const result = await owner.call('/api/merchants', 'POST', { name: 'Comercio' }); assert.equal(result.status, 201); return result.value.merchantId; }
  return { ...app, client, account, merchant };
}
async function booking(owner, merchantId, overrides = {}) { const data = (await owner.call(`/api/merchants/${merchantId}/calendar`)).value; return { merchantId, resourceId: data.merchants[0].resources[0].id, title: 'Consulta', customer: 'Cliente', startLocal: nextDay() + 'T10:00', durationMinutes: 60, status: 'confirmed', kind: 'appointment', notes: 'Nota privada', buyerId: null, chargeId: null, repeatCount: 1, ...overrides }; }

test('Guardián gates high amounts, binds single-use confirmation and preserves financial ownership', async () => {
  const app = await setup(); try {
    const owner = await app.account('owner@example.com'); const id = await app.merchant(owner); const base = `/api/merchants/${id}`;
    const rules = { version: 1, reviewAboveCents: 10000, denyAboveCents: 100000, burstLimit: 20, windowMinutes: 10 };
    assert.equal((await owner.call(base + '/guardian/rules', 'PUT', rules)).status, 200);
    assert.equal((await owner.call(base + '/guardian/rules', 'PUT', rules)).status, 409);
    const draft = { ...input, amountCents: 20000 }; const first = await owner.call(base + '/charges', 'POST', draft);
    assert.equal(first.status, 409); assert.equal(first.value.code, 'GUARDIAN_REVIEW'); assert.equal(typeof first.value.guardianToken, 'string');
    assert.equal((await owner.call(base + '/payments')).value.charges.length, 0);
    assert.equal((await owner.call(base + '/charges', 'POST', { ...draft, amountCents: 30000, guardianToken: first.value.guardianToken })).status, 409);
    const confirmed = await owner.call(base + '/charges', 'POST', { ...draft, guardianToken: first.value.guardianToken }); assert.equal(confirmed.status, 201);
    assert.equal((await owner.call(base + '/charges', 'POST', { ...draft, guardianToken: first.value.guardianToken })).status, 409);
    assert.equal((await owner.call(base + '/charges', 'POST', { ...draft, amountCents: 100001 })).status, 422);
    assert.deepEqual((await owner.call('/api/account/charges')).value, []);
    const before = (await owner.call(base + '/payments')).value;
    const dashboard = (await owner.call(base + '/guardian')).value; assert.equal(dashboard.alerts.length, 1);
    const alert = dashboard.alerts[0]; const review = { chargeId: alert.chargeId, alertId: alert.id, version: alert.ruleVersion, note: 'Importe revisado con el cliente.' };
    assert.equal((await owner.call(base + '/guardian/review', 'POST', review)).status, 200);
    assert.equal((await owner.call(base + '/guardian/review', 'POST', review)).status, 200);
    assert.deepEqual((await owner.call(base + '/payments')).value, before);
    const audited = (await owner.call(base + '/guardian')).value; assert.equal(audited.alerts[0].status, 'reviewed'); assert.equal(audited.audit.filter((entry) => entry.action === 'Alerta revisada').length, 1);
    const stale = await owner.call(base + '/charges', 'POST', draft);
    assert.equal((await owner.call(base + '/guardian/rules', 'PUT', { ...rules, version: 2 })).status, 200);
    assert.equal((await owner.call(base + '/charges', 'POST', { ...draft, guardianToken: stale.value.guardianToken })).status, 409);
  } finally { await app.close(); }
});

test('Guardián scopes personal observations and checks links without fetching external sites', async () => {
  const app = await setup(); let visits = 0; const external = createServer((_req, res) => { visits++; res.end('external'); }); await new Promise((done) => external.listen(0, '127.0.0.1', done));
  try {
    const owner = await app.account('owner@example.com'); const buyer = await app.account('buyer@example.com'); const other = await app.account('other@example.com'); const id = await app.merchant(owner); const base = `/api/merchants/${id}`;
    const settings = (await owner.call(base + '/settings')).value;
    const result = await buyer.call(`/api/public/business/${settings.slug}`, 'POST', input); assert.equal(result.status, 201);
    const url = origin + '/pay/' + result.value.token;
    assert.equal((await buyer.call('/api/account/guardian/check-link', 'POST', { url })).value.decision, 'recognized');
    assert.equal((await app.client().call(`/api/public/charges/${result.value.token}/guardian`)).value.decision, 'recognized');
    const foreign = await buyer.call('/api/account/guardian/check-link', 'POST', { url: `http://127.0.0.1:${external.address().port}/pay/test` }); assert.equal(foreign.value.decision, 'unknown'); assert.equal(visits, 0);
    assert.equal((await buyer.call('/api/account/guardian')).value.totalChecked, 1); assert.equal((await other.call('/api/account/guardian')).value.totalChecked, 0);
    assert.equal((await other.call(base + '/guardian')).status, 403); assert.equal((await buyer.call('/api/account/guardian/rules', 'PUT', {})).status, 404);
    const memberships = await owner.call(base + '/invitations', 'POST', { email: other.user.email, role: 'operator' }); await other.call('/api/invitations/accept', 'POST', { token: memberships.value.token });
    assert.equal((await other.call(base + '/guardian/rules', 'PUT', {})).status, 403); assert.equal((await other.call(base + '/guardian')).status, 200); assert.equal((await other.call(base + '/guardian')).value.audit.length, 0);
  } finally { await new Promise((done) => external.close(done)); await app.close(); }
});

test('calendar reserves atomically, preserves versions and separates appointment completion from payment', async () => {
  const app = await setup(); try {
    const owner = await app.account('owner@example.com'); const buyer = await app.account('buyer@example.com'); const other = await app.account('other@example.com'); const id = await app.merchant(owner); const base = `/api/merchants/${id}`;
    const settings = (await owner.call(base + '/settings')).value;
    const request = await buyer.call(`/api/public/business/${settings.slug}`, 'POST', input); const charge = (await app.client().call(`/api/public/charges/${request.value.token}`)).value.charge;
    const draft = await booking(owner, id, { chargeId: charge.id });
    const [first, competing] = await Promise.all([owner.call(base + '/calendar', 'POST', draft), owner.call(base + '/calendar', 'POST', draft)]);
    assert.deepEqual([first.status, competing.status].sort(), [201, 409]);
    const event = (first.status === 201 ? first : competing).value[0];
    assert.equal(event.buyerId, buyer.user.id);
    const personal = (await buyer.call('/api/account/calendar')).value; assert.equal(personal.appointments.length, 1); assert.equal(personal.appointments[0].notes, '');
    assert.equal((await other.call('/api/account/calendar')).value.appointments.length, 0);
    assert.equal((await other.call(`/api/account/calendar/appointments/${event.id}`, 'PATCH', { version: 1, status: 'cancelled' })).status, 404);
    const moved = await buyer.call(`/api/account/calendar/appointments/${event.id}`, 'PATCH', { version: 1, startLocal: nextDay(2) + 'T11:00', notes: 'no autorizado' }); assert.equal(moved.status, 200); assert.equal(moved.value.status, 'pending'); assert.equal(moved.value.notes, '');
    assert.equal((await owner.call(base + `/calendar/appointments/${event.id}`, 'PATCH', { version: 1, status: 'cancelled' })).status, 409);
    let current = moved.value;
    for (const status of ['confirmed', 'in_progress', 'completed']) { const changed = await owner.call(base + `/calendar/appointments/${event.id}`, 'PATCH', { version: current.version, status }); assert.equal(changed.status, 200); current = changed.value; }
    assert.equal((await owner.call(base + `/calendar/appointments/${event.id}`, 'PATCH', { version: current.version, startLocal: nextDay(3) + 'T10:00' })).status, 409);
    const history = await buyer.call(`/api/account/calendar/appointments/${event.id}/history`); assert.equal(history.status, 200); assert.equal(history.value.length, 5); assert(!('notes' in history.value[0]));
    assert.equal((await owner.call(base + '/payments')).value.movements.length, 0); assert.equal((await app.client().call(`/api/public/charges/${request.value.token}`)).value.balanceCents, input.amountCents);
  } finally { await app.close(); }
});

test('calendar series roll back on conflicts, resources enforce simultaneous capacity and private notes stay private', async () => {
  const app = await setup(); try {
    const owner = await app.account('owner@example.com'); const other = await app.account('other@example.com'); const id = await app.merchant(owner); const base = `/api/merchants/${id}`;
    const draft = await booking(owner, id, { startLocal: nextDay(8) + 'T14:00' }); assert.equal((await owner.call(base + '/calendar', 'POST', draft)).status, 201);
    const series = await owner.call(base + '/calendar', 'POST', { ...draft, startLocal: nextDay() + 'T14:00', repeatCount: 2 }); assert.equal(series.status, 409); assert.equal((await owner.call(base + '/calendar')).value.appointments.length, 1);
    const resource = await owner.call(base + '/calendar/resources', 'POST', { name: 'Dos cupos', capacity: 2 }); assert.equal(resource.status, 201);
    const target = { ...draft, resourceId: resource.value.id, startLocal: nextDay() + 'T09:00', durationMinutes: 60 };
    assert.equal((await owner.call(base + '/calendar', 'POST', target)).status, 201);
    assert.equal((await owner.call(base + '/calendar', 'POST', { ...target, startLocal: nextDay() + 'T10:00' })).status, 201);
    assert.equal((await owner.call(base + '/calendar', 'POST', { ...target, durationMinutes: 120 })).status, 201);
    assert.equal((await owner.call(base + '/calendar', 'POST', { ...target, startLocal: nextDay() + 'T09:30' })).status, 409);
    assert.equal((await owner.call(base + '/calendar', 'POST', { ...target, kind: 'block' })).status, 409);
    const block = await owner.call(base + '/calendar', 'POST', { ...target, startLocal: nextDay() + 'T16:00', kind: 'block' }); assert.equal(block.status, 201);
    assert.equal((await owner.call(base + '/calendar', 'POST', { ...target, startLocal: nextDay() + 'T16:30' })).status, 409);
    assert.equal((await owner.call(base + `/calendar/appointments/${block.value[0].id}`, 'PATCH', { version: 1, status: 'completed' })).status, 409);
    const invitation = await owner.call(base + '/invitations', 'POST', { email: other.user.email, role: 'operator' }); await other.call('/api/invitations/accept', 'POST', { token: invitation.value.token });
    assert.equal((await other.call(base + '/calendar/resources', 'POST', { name: 'No permitido', capacity: 1 })).status, 403);
    assert.equal((await other.call(base + '/calendar', 'POST', { ...target, startLocal: nextDay(3) + 'T10:00', kind: 'block' })).status, 403);
  } finally { await app.close(); }
});

test('personal calendar validates commerce, forced buyer identity and initial pending status', async () => {
  const app = await setup(); try {
    const owner = await app.account('owner@example.com'); const buyer = await app.account('buyer@example.com'); const wrong = await app.account('wrong@example.com'); const id = await app.merchant(owner); const base = `/api/merchants/${id}`;
    const draft = await booking(owner, id);
    assert.equal((await buyer.call('/api/account/calendar', 'POST', draft)).status, 403);
    const settings = (await owner.call(base + '/settings')).value; await buyer.call(`/api/public/business/${settings.slug}`, 'POST', input);
    const result = await buyer.call('/api/account/calendar', 'POST', { ...draft, buyerId: wrong.user.id, status: 'completed', kind: 'block', notes: 'Visible solo al vendedor' });
    assert.equal(result.status, 201); assert.equal(result.value[0].buyerId, buyer.user.id); assert.equal(result.value[0].status, 'pending'); assert.equal(result.value[0].kind, 'appointment'); assert.equal(result.value[0].notes, '');
    const cancelled = await buyer.call(`/api/account/calendar/appointments/${result.value[0].id}`, 'PATCH', { version: 1, status: 'cancelled' }); assert.equal(cancelled.status, 200);
    assert.equal((await owner.call(base + '/calendar', 'POST', draft)).status, 201);
  } finally { await app.close(); }
});

test('charge note is stored for the merchant, validated and never exposed to the buyer or public page', async () => {
  const app = await setup();
  try {
    const owner = await app.account('owner@example.com'); const buyer = await app.account('buyer@example.com'); const id = await app.merchant(owner); const base = `/api/merchants/${id}`;
    const note = '5 al pastor, sin cebolla.\nEntregar en mesa 4.';
    const created = await owner.call(base + '/charges', 'POST', { ...input, note: `  ${note}  ` }); assert.equal(created.status, 201);
    assert.equal(created.value.charge.note, note);
    assert.equal((await owner.call(base + '/payments')).value.charges.find((item) => item.id === created.value.charge.id).note, note);
    assert.equal((await owner.call(base + '/charges', 'POST', { ...input, note: 'x'.repeat(501) })).status, 400);
    assert.equal('note' in (await owner.call(base + '/charges', 'POST', { ...input, note: '   ' })).value.charge, false);
    const settings = (await owner.call(base + '/settings')).value;
    const request = await buyer.call(`/api/public/business/${settings.slug}`, 'POST', { ...input, note: 'Nota privada del comercio' }); assert.equal(request.status, 201);
    assert.equal('note' in (await app.client().call(`/api/public/charges/${request.value.token}`)).value.charge, false);
    const personal = (await buyer.call('/api/account/charges')).value;
    assert.equal(personal.length, 1); assert.equal('note' in personal[0].charge, false);
    assert.equal((await owner.call(base + '/payments')).value.charges.some((item) => item.note === 'Nota privada del comercio'), true);
  } finally { await app.close(); }
});
