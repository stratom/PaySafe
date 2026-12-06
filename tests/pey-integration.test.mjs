import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createApplication } from '../src/app/server/index.mjs';
import { migrate } from '../src/platform/server/migrations.mjs';
import { signStandardWebhook } from '../src/features/payments/server/webhook-signature.mjs';
import { postgresFixture } from './helpers/postgres.mjs';

const origin = 'https://paysafe.example';
const password = 'Una-Clave-Larga-123';

function createPeyStub() {
  const calls = [];
  const counters = {};
  let transactions = [];
  const fetchImpl = async (url, init) => {
    const pathname = new URL(url).pathname;
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method, pathname, body, headers: init.headers });
    const seq = (counters[pathname] = (counters[pathname] || 0) + 1);
    if (pathname === '/codi/qr') {
      return new Response(JSON.stringify({ id: `qr_pey_${seq}`, qrString: `CODI-QR-${seq}` }), { status: 201 });
    }
    if (pathname === '/codi/pn') {
      return new Response(JSON.stringify({ transactionId: `pn_tx_${seq}`, codiId: `pn_codi_${seq}` }), { status: 201 });
    }
    if (pathname === '/payment-link/create') {
      return new Response(JSON.stringify({ id: `link_pey_${seq}`, url: `https://pay.pey.mx/${seq}` }), { status: 201 });
    }
    if (pathname === '/transaction/api-key') {
      return new Response(JSON.stringify({ items: transactions, nextToken: null }), { status: 200 });
    }
    return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 });
  };
  return {
    calls,
    fetchImpl,
    setTransactions(items) { transactions = items; },
  };
}

async function setup({ pey = undefined, connectionString = '', schema = 'paysafe' } = {}) {
  const app = await createApplication({ filename: ':memory:', origin, connectionString, schema, pey, nodeEnv: 'test' });
  await new Promise((done) => app.server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  function client() {
    let cookie = '';
    return {
      async call(path, method = 'GET', data, extra = {}) {
        const response = await fetch(`${base}${path}`, {
          method,
          headers: {
            Origin: origin,
            ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(cookie ? { Cookie: cookie } : {}),
            ...extra,
          },
          body: data === undefined ? undefined : JSON.stringify(data),
        });
        if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
        return { status: response.status, value: await response.json() };
      },
    };
  }
  async function register(email, name = 'Cuenta') {
    const c = client();
    const res = await c.call('/api/auth/register', 'POST', { name, email, password });
    assert.equal(res.status, 201);
    return { ...c, user: res.value.user };
  }
  async function sendWebhook(secret, event, webhookId) {
    const rawBody = JSON.stringify(event);
    const ts = Math.floor(Date.now() / 1000);
    const sig = signStandardWebhook(secret, webhookId, ts, rawBody);
    const response = await fetch(`${base}/api/webhooks/pey`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'webhook-id': webhookId,
        'webhook-timestamp': String(ts),
        'webhook-signature': sig,
      },
      body: rawBody,
    });
    return { status: response.status, value: await response.json() };
  }
  return { ...app, base, client, register, sendWebhook };
}

test('PEY engine without API key rejects instrument creation explicitly', async () => {
  const app = await setup({ pey: { apiKey: '', webhookSecret: '', testAmountCents: null } });
  try {
    const owner = await app.register('owner@example.com');
    const m = (await owner.call('/api/merchants', 'POST', { name: 'Sin PEY' })).value.merchantId;
    const ch = (await owner.call(`/api/merchants/${m}/charges`, 'POST', {
      customer: 'Cliente', concept: 'Servicio', phone: '', amountCents: 5000, channel: 'counter', expiresInMinutes: 60,
    })).value.charge;
    const res = await owner.call(`/api/merchants/${m}/charges/${ch.id}/instruments`, 'POST', { kind: 'qr' });
    assert.equal(res.status, 503);
    assert.equal((await app.client().call(`/api/public/charges/${ch.publicToken}`)).value.pey.enabled, false);
  } finally {
    await app.close();
  }
});

test('PEY engine keeps same charge ID across methods, isolates merchants with PEY_TEST_AMOUNT=0.01 and enforces idempotency', async () => {
  const stub = createPeyStub();
  const secret = `whsec_${randomBytes(24).toString('base64')}`;
  const app = await setup({
    pey: {
      apiKey: 'pey_live_test_key',
      webhookSecret: secret,
      testAmountCents: 1,
      testCreditMode: 'requested',
      fetchImpl: stub.fetchImpl,
    },
  });
  try {
    const ownerA = await app.register('a@example.com');
    const ownerB = await app.register('b@example.com');
    const mA = (await ownerA.call('/api/merchants', 'POST', { name: 'Comercio A' })).value.merchantId;
    const mB = (await ownerB.call('/api/merchants', 'POST', { name: 'Comercio B' })).value.merchantId;

    const chargeA = (await ownerA.call(`/api/merchants/${mA}/charges`, 'POST', {
      customer: 'Ana', concept: 'Consulta #1', phone: '5511223344', amountCents: 15000, channel: 'counter', expiresInMinutes: 60,
    })).value.charge;
    const chargeB = (await ownerB.call(`/api/merchants/${mB}/charges`, 'POST', {
      customer: 'Beto', concept: 'Servicio #2', phone: '', amountCents: 25000, channel: 'counter', expiresInMinutes: 60,
    })).value.charge;

    // Emit QR for A (sends 0.01 to PEY because PEY_TEST_AMOUNT=0.01)
    const qrA = await ownerA.call(`/api/merchants/${mA}/charges/${chargeA.id}/instruments`, 'POST', { kind: 'qr' });
    assert.equal(qrA.status, 201);
    assert.equal(qrA.value.instrument.chargeId, chargeA.id);
    assert.equal(qrA.value.instrument.chargedAmountCents, 1);
    assert.equal(qrA.value.instrument.requestedAmountCents, 15000);
    assert.equal(qrA.value.instrument.isTestAmount, true);
    assert.equal(stub.calls[0].body.amount, 0.01);

    // Switch method to Link on the SAME chargeA
    const linkA = await ownerA.call(`/api/merchants/${mA}/charges/${chargeA.id}/instruments`, 'POST', { kind: 'link' });
    assert.equal(linkA.status, 201);
    assert.equal(linkA.value.instrument.chargeId, chargeA.id);
    assert.match(linkA.value.instrument.paymentUrl, /^https:\/\/pay\.pey\.mx\//);
    assert.equal(stub.calls[1].body.amount, 0.01);
    assert.equal(stub.calls[1].body.clientReferenceId, chargeA.id);

    // Public endpoint allows QR/Link, rejects Push, and never leaks pey_id
    const pubPush = await app.client().call(`/api/public/charges/${chargeB.publicToken}/instruments`, 'POST', { kind: 'push' });
    assert.equal(pubPush.status, 400);
    const pubQrB = await app.client().call(`/api/public/charges/${chargeB.publicToken}/instruments`, 'POST', { kind: 'qr' });
    assert.equal(pubQrB.status, 201);
    assert.equal('pey_id' in pubQrB.value.instrument, false);

    // Unsigned webhook must be rejected with 401 even without Origin header
    const unsigned = await fetch(`${app.base}/api/webhooks/pey`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'codi.qr.payment_received', amount: 0.01, codiQrId: 'qr_pey_2', transactionId: 'tx_bad' }),
    });
    assert.equal(unsigned.status, 401);

    // Signed QR webhook WITHOUT metadata must match ONLY chargeB (via codiQrId = qr_pey_2) and NOT chargeA
    const whB = await app.sendWebhook(secret, {
      type: 'codi.qr.payment_received',
      amount: 0.01,
      codiQrId: 'qr_pey_2',
      transactionId: 'tx_qr_b_1',
      datePaid: Math.floor(Date.now() / 1000),
    }, 'wh_b_1');
    assert.equal(whB.status, 200);
    assert.equal(whB.value.result, 'paid');
    assert.equal(whB.value.chargeId, chargeB.id);

    const stateB = (await ownerB.call(`/api/merchants/${mB}/payments`)).value;
    assert.equal(stateB.movements.length, 1);
    assert.equal(stateB.movements[0].amountCents, 25000);
    assert.equal(stateB.movements[0].isTestPayment, true);
    assert.equal(stateB.movements[0].providerChargedCents, 1);
    assert.equal((await ownerA.call(`/api/merchants/${mA}/payments`)).value.movements.length, 0);

    // Replay same webhook-id -> duplicate; replay same transactionId with new webhook-id -> already_paid
    assert.equal((await app.sendWebhook(secret, {
      type: 'codi.qr.payment_received', amount: 0.01, codiQrId: 'qr_pey_2', transactionId: 'tx_qr_b_1', datePaid: Math.floor(Date.now() / 1000),
    }, 'wh_b_1')).value.result, 'duplicate');
    assert.equal((await app.sendWebhook(secret, {
      type: 'codi.qr.payment_received', amount: 0.01, codiQrId: 'qr_pey_2', transactionId: 'tx_qr_b_1', datePaid: Math.floor(Date.now() / 1000),
    }, 'wh_b_2')).value.result, 'already_paid');
    assert.equal((await ownerB.call(`/api/merchants/${mB}/payments`)).value.movements.length, 1);

    // Foreign chargeId in webhook with same 0.01 amount MUST NOT match chargeA by amount; goes to orphans
    const foreignWh = await app.sendWebhook(secret, {
      type: 'codi.qr.payment_received',
      amount: 0.01,
      codiQrId: 'qr_other_app',
      transactionId: 'tx_foreign_1',
      datePaid: Math.floor(Date.now() / 1000),
      metadata: { externalMetadata: { chargeId: 'deleted_charge' } },
    }, 'wh_foreign_1');
    assert.equal(foreignWh.value.result, 'orphan');
    assert.equal((await ownerA.call(`/api/merchants/${mA}/payments`)).value.movements.length, 0);

    // Paid link webhook settles chargeA via transactions[0].amountBreakdown.base
    const linkWhA = await app.sendWebhook(secret, {
      type: 'payment_link.status_updated',
      paymentLinkId: 'link_pey_1',
      status: 'paid',
      clientReferenceId: chargeA.id,
      transactions: [{ transactionId: 'tx_link_a_1', datePaid: Math.floor(Date.now() / 1000), amountBreakdown: { base: 0.01 } }],
    }, 'wh_link_a_1');
    assert.equal(linkWhA.value.result, 'paid');
    const stateA = (await ownerA.call(`/api/merchants/${mA}/payments`)).value;
    assert.equal(stateA.movements.length, 1);
    assert.equal(stateA.movements[0].amountCents, 15000);
    assert.equal(stateA.movements[0].method, 'Enlace de pago');

    // Cancelled charge receiving late webhook records orphan and does NOT create movement
    const chargeCancelled = (await ownerA.call(`/api/merchants/${mA}/charges`, 'POST', {
      customer: 'Carlos', concept: 'Cancelado', phone: '5599887766', amountCents: 8000, channel: 'whatsapp', expiresInMinutes: 60,
    })).value.charge;
    const pushC = await ownerA.call(`/api/merchants/${mA}/charges/${chargeCancelled.id}/instruments`, 'POST', { kind: 'push' });
    assert.equal(pushC.status, 201);
    assert.equal((await ownerA.call(`/api/merchants/${mA}/charges/${chargeCancelled.id}/cancel`, 'POST', {})).status, 200);
    const lateWh = await app.sendWebhook(secret, {
      type: 'codi.pn.payment_received',
      amount: 0.01,
      transactionId: 'tx_late_cancel',
      datePaid: Math.floor(Date.now() / 1000),
      metadata: { externalMetadata: { chargeId: chargeCancelled.id, instrumentId: pushC.value.instrument.id } },
    }, 'wh_late_cancel');
    assert.equal(lateWh.value.result, 'orphan');
    assert.equal((await ownerA.call(`/api/merchants/${mA}/payments`)).value.movements.length, 1);

    // Reconciliation settles pending push instrument via GET /transaction/api-key
    const chargeRec = (await ownerA.call(`/api/merchants/${mA}/charges`, 'POST', {
      customer: 'Diana', concept: 'Conciliación', phone: '5544332211', amountCents: 9000, channel: 'whatsapp', expiresInMinutes: 60,
    })).value.charge;
    const pushRec = await ownerA.call(`/api/merchants/${mA}/charges/${chargeRec.id}/instruments`, 'POST', { kind: 'push' });
    assert.equal(pushRec.status, 201);
    stub.setTransactions([
      {
        id: 'tx_foreign_ignore',
        status: 'PAID',
        amount: 0.01,
        payableType: 'API_CODI_QR',
        payableId: 'qr_not_ours',
        datePaid: Math.floor(Date.now() / 1000),
        dateCreated: Math.floor(Date.now() / 1000),
      },
      {
        id: 'tx_rec_1',
        status: 'PAID',
        amount: 0.01,
        payableType: 'API_CODI_PN',
        payableId: 'pn_codi_2',
        description: 'Conciliación',
        datePaid: Math.floor(Date.now() / 1000),
        dateCreated: Math.floor(Date.now() / 1000),
        metadata: { externalMetadata: { chargeId: chargeRec.id, instrumentId: pushRec.value.instrument.id } },
      },
    ]);
    const recRes = await ownerA.call(`/api/merchants/${mA}/charges/${chargeRec.id}/reconcile`, 'POST', {});
    assert.equal(recRes.status, 200);
    assert.equal(recRes.value.matched, 1);
    assert.equal(recRes.value.state.movements.filter((m) => m.chargeId === chargeRec.id).length, 1);
    assert.equal(Number((await app.db.prepare('SELECT count(*) AS n FROM payment_orphan_events').get()).n), 2);
  } finally {
    await app.close();
  }
});

test('PEY PostgreSQL migration creates new tables, sequence and paysafe_api privileges', async () => {
  const fixture = await postgresFixture();
  const stub = createPeyStub();
  let app;
  try {
    await migrate(fixture.db);
    const prevPool = process.env.DB_POOL_MAX;
    process.env.DB_POOL_MAX = String(fixture.poolMax);
    try {
      app = await setup({
        connectionString: fixture.connectionString,
        schema: fixture.schema,
        pey: { apiKey: 'pey_pg_key', webhookSecret: '', testAmountCents: 1, fetchImpl: stub.fetchImpl },
      });
    } finally {
      if (prevPool === undefined) delete process.env.DB_POOL_MAX;
      else process.env.DB_POOL_MAX = prevPool;
    }

    const owner = await app.register('pg-pey@example.com');
    const merchantId = (await owner.call('/api/merchants', 'POST', { name: 'PG Comercios' })).value.merchantId;
    const charge = (await owner.call(`/api/merchants/${merchantId}/charges`, 'POST', {
      customer: 'PG Cliente', concept: 'Prueba PG', phone: '', amountCents: 3000, channel: 'counter', expiresInMinutes: 60,
    })).value.charge;
    const inst = await owner.call(`/api/merchants/${merchantId}/charges/${charge.id}/instruments`, 'POST', { kind: 'qr' });
    assert.equal(inst.status, 201);
    assert.equal(inst.value.instrument.chargedAmountCents, 1);

    const grants = await fixture.db.query(
      "SELECT has_table_privilege('paysafe_api',$1,'INSERT') AS can_inst, has_table_privilege('paysafe_api',$2,'INSERT') AS can_wh, has_sequence_privilege('paysafe_api',$3,'USAGE') AS can_seq",
      [`${fixture.schema}.payment_instruments`, `${fixture.schema}.payment_webhook_events`, `${fixture.schema}.payment_numref_seq`]
    );
    assert.equal(grants.rows[0].can_inst, true);
    assert.equal(grants.rows[0].can_wh, true);
    assert.equal(grants.rows[0].can_seq, true);
  } finally {
    if (app) await app.close();
    await fixture.close();
  }
});
