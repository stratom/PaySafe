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
      return new Response(JSON.stringify({ id: `qr_pey_${seq}`, qrString: JSON.stringify({ TYP: 20, v: { DEV: `stub-${seq}` }, ic: { IDC: `CODI-QR-${seq}` } }) }), { status: 201 });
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
    // Sin PEY_WEBHOOK_SECRET ningún webhook se acepta, ni siquiera con un id de instrumento válido.
    const forged = await fetch(`${app.base}/api/webhooks/pey`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'codi.payment.completed', chargeId: ch.id, status: 'paid', amount: 50 }),
    });
    assert.equal(forged.status, 503);
    const after = (await owner.call(`/api/merchants/${m}/charges`)).value;
    assert.equal(JSON.stringify(after).includes('"paid"'), false);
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
    assert.match(inst.value.instrument.verifyCode, /^[0-9A-HJKMNP-TV-Z]{6}$/);
    const { lookupQrInstrument } = await import('../src/features/payments/server/qr-verification.mjs');
    const found = await lookupQrInstrument(app.db, { reference: charge.reference, code: inst.value.instrument.verifyCode });
    assert.equal(found.merchantId, merchantId);
    assert.equal(found.instrumentStatus, 'pending');

    const grants = await fixture.db.query(
      "SELECT has_table_privilege('paysafe_api',$1,'INSERT') AS can_inst, has_table_privilege('paysafe_api',$2,'INSERT') AS can_wh, has_sequence_privilege('paysafe_api',$3,'USAGE') AS can_seq",
      [`${fixture.schema}.payment_instruments`, `${fixture.schema}.payment_webhook_events`, `${fixture.schema}.payment_numref_seq`]
    );
    assert.equal(grants.rows[0].can_inst, true);
    assert.equal(grants.rows[0].can_wh, true);
    assert.equal(grants.rows[0].can_seq, true);
    const chatGrants = await fixture.db.query(
      "SELECT bool_and(has_table_privilege('paysafe_api', t, 'INSERT')) AS ok FROM unnest($1::text[]) AS t",
      [[`${fixture.schema}.chat_conversations`, `${fixture.schema}.chat_orders`, `${fixture.schema}.chat_messages`]]
    );
    assert.equal(chatGrants.rows[0].ok, true);

    // Pedidos por chat sobre PostgreSQL: abrir, pedir, aprobar con cobro y leer el hilo.
    const slug = (await owner.call(`/api/merchants/${merchantId}/context`)).value.slug;
    const buyer = await app.register('pg-chat-buyer@example.com', 'Cliente PG');
    const conv = (await buyer.call('/api/account/conversations', 'POST', { slug })).value;
    const order = (await buyer.call(`/api/account/conversations/${conv.id}/orders`, 'POST', { text: 'Pedido PG' })).value;
    const approved = await owner.call(`/api/merchants/${merchantId}/orders/${order.id}/approve`, 'POST', { amountCents: 4200 });
    assert.equal(approved.status, 200);
    const thread = (await buyer.call(`/api/account/conversations/${conv.id}`)).value;
    assert.deepEqual(thread.messages.map((item) => item.kind), ['order', 'charge']);
    assert.ok(thread.messages[1].cursor > thread.messages[0].cursor);
    assert.equal(thread.charges[approved.value.chargeId].amountCents, 4200);
  } finally {
    if (app) await app.close();
    await fixture.close();
  }
});

test('Guardián QR: each issued CoDi QR gets a fingerprint and short code, lookup returns only a minimal projection', async () => {
  const { lookupQrInstrument, backfillQrVerification } = await import('../src/features/payments/server/qr-verification.mjs');
  const stub = createPeyStub();
  const secret = `whsec_${randomBytes(24).toString('base64')}`;
  const app = await setup({ pey: { apiKey: 'pey_live_test_key', webhookSecret: secret, testAmountCents: 1, fetchImpl: stub.fetchImpl } });
  try {
    const ownerA = await app.register('qa@example.com');
    const ownerB = await app.register('qb@example.com');
    const mA = (await ownerA.call('/api/merchants', 'POST', { name: 'Tacos A' })).value.merchantId;
    const mB = (await ownerB.call('/api/merchants', 'POST', { name: 'Tacos B' })).value.merchantId;
    const newCharge = async (owner, m, extra = {}) => (await owner.call(`/api/merchants/${m}/charges`, 'POST', {
      customer: 'Cliente privado', concept: 'Pedido', phone: '5511223344', amountCents: 15000, channel: 'counter', expiresInMinutes: 60, note: 'nota interna', ...extra,
    })).value.charge;
    const chargeA = await newCharge(ownerA, mA);
    const chargeB = await newCharge(ownerB, mB);
    assert.equal(chargeA.reference, chargeB.reference, 'cada comercio numera sus referencias desde el mismo valor');

    const qrA = (await ownerA.call(`/api/merchants/${mA}/charges/${chargeA.id}/instruments`, 'POST', { kind: 'qr' })).value.instrument;
    const qrB = (await ownerB.call(`/api/merchants/${mB}/charges/${chargeB.id}/instruments`, 'POST', { kind: 'qr' })).value.instrument;
    assert.match(qrA.verifyCode, /^[0-9A-HJKMNP-TV-Z]{6}$/);
    assert.equal('qr_hash' in qrA || 'qrHash' in qrA, false);
    assert.equal((await app.client().call(`/api/public/charges/${chargeA.publicToken}`)).value.instrument.verifyCode, qrA.verifyCode);

    // Por contenido exacto: identifica el comercio correcto aunque la referencia se repita entre comercios.
    const byQr = await lookupQrInstrument(app.db, { qr: `  ${qrA.qrString}\n` });
    assert.deepEqual(Object.keys(byQr).sort(), ['amountCents', 'balanceCents', 'chargeStatus', 'chargedAmountCents', 'expiresAt', 'instrumentId', 'instrumentStatus', 'isTestAmount', 'merchantId', 'method', 'reference'].sort());
    assert.equal(byQr.merchantId, mA);
    assert.equal(byQr.method, 'qr');
    assert.equal(byQr.amountCents, 15000);
    assert.equal(byQr.chargedAmountCents, 1);
    assert.equal(byQr.isTestAmount, true);
    assert.equal(byQr.instrumentStatus, 'pending');
    assert.equal(byQr.chargeStatus, 'pending');
    const serialized = JSON.stringify(byQr);
    for (const secretValue of ['Cliente privado', '5511223344', 'nota interna', 'qr_pey_', chargeA.publicToken]) assert.equal(serialized.includes(secretValue), false, secretValue);
    assert.equal((await lookupQrInstrument(app.db, { qr: qrB.qrString })).merchantId, mB);

    // Por referencia + código, tolerando minúsculas, guiones y O/0.
    const typed = qrA.verifyCode.toLowerCase().replace(/0/g, 'o').replace(/^(...)/, '$1-');
    const byCode = await lookupQrInstrument(app.db, { reference: chargeA.reference.toLowerCase(), code: typed });
    assert.equal(byCode.merchantId, mA);
    assert.equal(byCode.method, 'code');
    assert.equal(await lookupQrInstrument(app.db, { reference: 'CB-99999', code: qrA.verifyCode }), null);
    assert.equal(await lookupQrInstrument(app.db, { reference: chargeA.reference, code: qrA.verifyCode === 'ZZZZZZ' ? 'YYYYYY' : 'ZZZZZZ' }), null);
    assert.equal(await lookupQrInstrument(app.db, { qr: 'QR-FALSO-PEGADO' }), null);
    assert.equal(await lookupQrInstrument(app.db, { qr: '' }), null);

    // Estados: vencido por tiempo, reemplazado por otro método y pagado.
    assert.equal((await lookupQrInstrument(app.db, { qr: qrA.qrString }, Date.now() + 2 * 3600_000)).instrumentStatus, 'expired');
    await ownerA.call(`/api/merchants/${mA}/charges/${chargeA.id}/instruments`, 'POST', { kind: 'link' });
    assert.equal((await lookupQrInstrument(app.db, { qr: qrA.qrString })).instrumentStatus, 'superseded');
    const paid = await app.sendWebhook(secret, { type: 'codi.qr.payment_received', amount: 0.01, codiQrId: 'qr_pey_2', transactionId: 'tx_qr_b', datePaid: Math.floor(Date.now() / 1000) }, 'wh_qr_b');
    assert.equal(paid.value.result, 'paid');
    const afterPay = await lookupQrInstrument(app.db, { qr: qrB.qrString });
    assert.equal(afterPay.instrumentStatus, 'paid');
    assert.equal(afterPay.chargeStatus, 'paid');
    assert.equal(afterPay.balanceCents, 0);

    // QR emitidos antes de esta capacidad se completan una sola vez.
    await app.db.prepare("UPDATE payment_instruments SET qr_hash=NULL, verify_code=NULL WHERE id=$1").run(qrA.id);
    assert.equal((await backfillQrVerification(app.db)).updated, 1);
    assert.equal((await backfillQrVerification(app.db)).updated, 0);
    assert.equal((await lookupQrInstrument(app.db, { qr: qrA.qrString })).instrumentId, qrA.id);
  } finally {
    await app.close();
  }
});

test('Guardián Verificar QR: endpoint público decide por QR exacto o referencia+código, sin filtrar datos ni modificar el cobro', async () => {
  const stub = createPeyStub();
  const secret = `whsec_${randomBytes(24).toString('base64')}`;
  const app = await setup({ pey: { apiKey: 'pey_live_test_key', webhookSecret: secret, testAmountCents: 1, fetchImpl: stub.fetchImpl } });
  try {
    const owner = await app.register('verify@example.com');
    const m = (await owner.call('/api/merchants', 'POST', { name: 'Tacos El Güero' })).value.merchantId;
    const charge = (await owner.call(`/api/merchants/${m}/charges`, 'POST', {
      customer: 'Cliente privado', concept: 'Pedido', phone: '5511223344', amountCents: 15000, channel: 'counter', expiresInMinutes: 60, note: 'nota interna',
    })).value.charge;
    const qr = (await owner.call(`/api/merchants/${m}/charges/${charge.id}/instruments`, 'POST', { kind: 'qr' })).value.instrument;
    const visitor = app.client();
    const verify = (payload) => visitor.call('/api/public/guardian/verify-qr', 'POST', payload);
    const before = JSON.stringify((await owner.call(`/api/merchants/${m}/payments`)).value);

    const byQr = await verify({ qr: qr.qrString });
    assert.equal(byQr.status, 200);
    assert.equal(byQr.value.decision, 'AUTHENTIC');
    assert.equal(byQr.value.merchantName, 'Tacos El Güero');
    assert.equal(byQr.value.reference, charge.reference);
    assert.equal(byQr.value.amountCents, 15000);
    assert.equal(byQr.value.isTestAmount, true);
    const leaked = JSON.stringify(byQr.value);
    for (const value of ['Cliente privado', '5511223344', 'nota interna', 'qr_pey_', charge.publicToken, m, qr.id]) assert.equal(leaked.includes(value), false, value);

    const byCode = await verify({ reference: charge.reference.toLowerCase(), code: `${qr.verifyCode.slice(0, 3)} ${qr.verifyCode.slice(3)}` });
    assert.equal(byCode.value.decision, 'AUTHENTIC');
    assert.equal((await verify({ qr: '{"TYP":20,"v":{"DEV":"falso"}}' })).value.decision, 'UNKNOWN');
    assert.equal((await verify({ qr: 'https://phishing.example/pagar' })).value.decision, 'NOT_CODI');
    assert.equal((await verify({ nada: true })).status, 400);

    // Referencia inexistente y código incorrecto dan la misma respuesta; al sexto fallo por referencia, 429.
    const wrong = qr.verifyCode === 'ZZZZZZ' ? 'YYYYYY' : 'ZZZZZZ';
    const missing = await verify({ reference: 'CB-99999', code: qr.verifyCode });
    const badCode = await verify({ reference: charge.reference, code: wrong });
    assert.deepEqual(missing.value, badCode.value);
    assert.equal(badCode.value.decision, 'UNKNOWN');
    for (let i = 0; i < 4; i++) assert.equal((await verify({ reference: charge.reference, code: wrong })).status, 200);
    const blocked = await verify({ reference: charge.reference, code: qr.verifyCode });
    assert.equal(blocked.status, 429, 'bloquea incluso con el código correcto tras 5 fallos');
    assert.equal((await verify({ qr: qr.qrString })).value.decision, 'AUTHENTIC', 'el QR exacto no depende del bloqueo por código');

    // Verificar no modifica nada.
    assert.equal(JSON.stringify((await owner.call(`/api/merchants/${m}/payments`)).value), before);

    // Reemplazado → NOT_ACTIVE; pagado → ALREADY_PAID. Nunca AUTHENTIC.
    assert.equal((await owner.call(`/api/merchants/${m}/charges/${charge.id}/instruments`, 'POST', { kind: 'push' })).status, 201);
    assert.equal((await verify({ qr: qr.qrString })).value.decision, 'NOT_ACTIVE');
    const second = (await owner.call(`/api/merchants/${m}/charges/${charge.id}/instruments`, 'POST', { kind: 'qr' })).value.instrument;
    assert.notEqual(second.id, qr.id);
    assert.equal((await verify({ qr: second.qrString })).value.decision, 'AUTHENTIC');
    const paid = await app.sendWebhook(secret, { type: 'codi.qr.payment_received', amount: 0.01, codiQrId: 'qr_pey_2', transactionId: 'tx_verify', datePaid: Math.floor(Date.now() / 1000) }, 'wh_verify');
    assert.equal(paid.value.result, 'paid');
    assert.equal((await verify({ qr: second.qrString })).value.decision, 'ALREADY_PAID');
  } finally {
    await app.close();
  }
});

test('Guardián check-link público: reconoce enlaces propios, rechaza externos y valida la entrada', async () => {
  const app = await setup({ pey: { apiKey: '', webhookSecret: '', testAmountCents: null } });
  try {
    const owner = await app.register('link@example.com');
    const m = (await owner.call('/api/merchants', 'POST', { name: 'Tacos Enlace' })).value.merchantId;
    const charge = (await owner.call(`/api/merchants/${m}/charges`, 'POST', { customer: 'Cliente privado', concept: 'Pedido', phone: '', amountCents: 5000, channel: 'counter', expiresInMinutes: 60 })).value.charge;
    const visitor = app.client();
    const check = (url) => visitor.call('/api/public/guardian/check-link', 'POST', { url });
    const own = await check(`${origin}/pay/${charge.publicToken}`);
    assert.equal(own.status, 200);
    assert.equal(own.value.decision, 'recognized');
    assert.equal(own.value.merchantName, 'Tacos Enlace');
    assert.equal(JSON.stringify(own.value).includes('Cliente privado'), false);
    assert.equal((await check('https://phishing.example/pay/abc')).value.decision, 'unknown');
    assert.equal((await visitor.call('/api/public/guardian/check-link', 'POST', { url: '' })).status, 400);
  } finally {
    await app.close();
  }
});

test('Pedidos por chat: el cliente pide, el comercio aprueba con QR, el pago queda en el chat y nadie ajeno ve la conversación', async () => {
  const stub = createPeyStub();
  const secret = `whsec_${randomBytes(24).toString('base64')}`;
  const app = await setup({ pey: { apiKey: 'pey_live_test_key', webhookSecret: secret, testAmountCents: 1, fetchImpl: stub.fetchImpl } });
  try {
    const owner = await app.register('chat-owner@example.com', 'Dueña');
    const created = await owner.call('/api/merchants', 'POST', { name: 'Tacos Chat' });
    const m = created.value.merchantId;
    const slug = (await owner.call(`/api/merchants/${m}/context`)).value.slug;
    const buyer = await app.register('chat-buyer@example.com', 'Ana Cliente');
    const stranger = await app.register('chat-stranger@example.com', 'Otra');

    const conv = (await buyer.call('/api/account/conversations', 'POST', { slug })).value;
    assert.equal(conv.merchantName, 'Tacos Chat');
    assert.equal((await buyer.call('/api/account/conversations', 'POST', { slug })).value.id, conv.id, 'una sola conversación por comercio');

    assert.equal((await buyer.call(`/api/account/conversations/${conv.id}/messages`, 'POST', { text: '  Hola, ¿tienen pastor?  ' })).status, 201);
    assert.equal((await buyer.call(`/api/account/conversations/${conv.id}/messages`, 'POST', { text: '   ' })).status, 400);
    const order = (await buyer.call(`/api/account/conversations/${conv.id}/orders`, 'POST', { text: '2 tacos al pastor\nsin cebolla' })).value;
    assert.equal(order.status, 'requested');

    // Aislamiento: nadie ajeno lee ni escribe.
    assert.equal((await stranger.call(`/api/account/conversations/${conv.id}`)).status, 404);
    assert.equal((await stranger.call(`/api/merchants/${m}/conversations`)).status, 403);
    assert.equal((await stranger.call(`/api/merchants/${m}/orders/${order.id}/approve`, 'POST', { amountCents: 9500 })).status, 403);

    const inbox = (await owner.call(`/api/merchants/${m}/conversations`)).value;
    assert.equal(inbox.length, 1);
    assert.equal(inbox[0].buyerName, 'Ana Cliente');
    assert.equal(inbox[0].openOrders, 1);
    assert.equal(inbox[0].unread, 2);
    await owner.call(`/api/merchants/${m}/conversations/${conv.id}`);
    assert.equal((await owner.call(`/api/merchants/${m}/conversations`)).value[0].unread, 0, 'abrir la conversación la marca leída');

    assert.equal((await owner.call(`/api/merchants/${m}/orders/${order.id}/approve`, 'POST', { amountCents: 0 })).status, 400);
    const approved = await owner.call(`/api/merchants/${m}/orders/${order.id}/approve`, 'POST', { amountCents: 9500 });
    assert.equal(approved.status, 200);
    assert.equal(approved.value.status, 'approved');
    assert.equal((await owner.call(`/api/merchants/${m}/orders/${order.id}/approve`, 'POST', { amountCents: 9500 })).status, 409, 'no se aprueba dos veces');

    const thread = (await buyer.call(`/api/account/conversations/${conv.id}`)).value;
    assert.deepEqual(thread.messages.map((item) => item.kind), ['text', 'order', 'charge']);
    const charge = thread.charges[approved.value.chargeId];
    assert.equal(charge.amountCents, 9500);
    assert.deepEqual([charge.businessName, charge.customer, charge.concept], ['Tacos Chat', 'Ana Cliente', '2 tacos al pastor']);
    assert.equal('note' in charge, false, 'la nota interna no llega al chat');
    assert.equal(charge.status, 'pending');
    assert.match(charge.qr.verifyCode, /^[0-9A-HJKMNP-TV-Z]{6}$/);
    // El cobro aparece en "Mis solicitudes" del cliente, con canal Chat WhatsApp y la nota interna oculta.
    const mine = (await buyer.call('/api/account/charges')).value;
    assert.equal(mine.length, 1);
    assert.equal(mine[0].charge.channel, 'chat');
    assert.equal('note' in mine[0].charge, false);

    const paid = await app.sendWebhook(secret, { type: 'codi.qr.payment_received', amount: 0.01, codiQrId: 'qr_pey_1', transactionId: 'tx_chat', datePaid: Math.floor(Date.now() / 1000) }, 'wh_chat');
    assert.equal(paid.value.result, 'paid');
    const after = (await buyer.call(`/api/account/conversations/${conv.id}?after=${thread.messages.at(-1).cursor}`)).value;
    assert.deepEqual(after.messages.map((item) => item.kind), ['paid']);
    assert.equal(after.charges[approved.value.chargeId].status, 'paid');

    // Rechazo y cancelación.
    const second = (await buyer.call(`/api/account/conversations/${conv.id}/orders`, 'POST', { text: 'Un agua' })).value;
    const third = (await buyer.call(`/api/account/conversations/${conv.id}/orders`, 'POST', { text: 'Otra cosa' })).value;
    assert.equal((await owner.call(`/api/merchants/${m}/orders/${second.id}/reject`, 'POST', { reason: 'Se acabó' })).value.status, 'rejected');
    assert.equal((await buyer.call(`/api/account/conversations/${conv.id}/orders/${third.id}/cancel`, 'POST', {})).value.status, 'cancelled');
    assert.equal((await buyer.call(`/api/account/conversations/${conv.id}/orders/${second.id}/cancel`, 'POST', {})).status, 409);
    const kinds = (await owner.call(`/api/merchants/${m}/conversations/${conv.id}`)).value.messages.map((item) => item.kind);
    assert.deepEqual(kinds.slice(-4), ['order', 'order', 'rejected', 'cancelled']);

    // Cobro directo desde el panel del vendedor y aprobación con concepto/nota propios.
    const base = `/api/merchants/${m}/conversations/${conv.id}/charges`;
    assert.equal((await stranger.call(base, 'POST', { amountCents: 5000, concept: 'Ajeno' })).status, 403);
    assert.equal((await owner.call(base, 'POST', { amountCents: 5000 })).status, 400, 'sin pedido, el concepto es obligatorio');
    assert.equal((await owner.call(base, 'POST', { amountCents: 5000, concept: 'x'.repeat(161) })).status, 400);
    assert.equal((await owner.call(base, 'POST', { amountCents: 5000, concept: 'Envío', phone: 'abc' })).status, 400, 'el teléfono se valida como en Cobros');
    const direct = await owner.call(base, 'POST', { amountCents: 5000, concept: 'Envío a domicilio', note: 'Colonia Centro', customer: 'Ana C.', expiresInMinutes: 15 });
    assert.equal(direct.status, 201);
    assert.equal(direct.value.status, 'approved');
    assert.equal(direct.value.description, 'Envío a domicilio');
    const fourth = (await buyer.call(`/api/account/conversations/${conv.id}/orders`, 'POST', { text: '3 quesadillas' })).value;
    const custom = await owner.call(`/api/merchants/${m}/orders/${fourth.id}/approve`, 'POST', { amountCents: 7000, concept: 'Quesadillas (3)', note: 'Salen en 10 min' });
    assert.equal(custom.status, 200);
    const latest = (await buyer.call(`/api/account/conversations/${conv.id}`)).value;
    assert.deepEqual(latest.messages.slice(-3).map((item) => item.kind), ['charge', 'order', 'charge']);
    assert.equal(latest.charges[direct.value.chargeId].amountCents, 5000);
    assert.equal(latest.charges[direct.value.chargeId].status, 'pending');
    const directCharge = (await buyer.call('/api/account/charges')).value.find((item) => item.charge.id === direct.value.chargeId).charge;
    assert.equal(directCharge.customer, 'Ana C.');
    assert.equal(Date.parse(directCharge.expiresAt) - Date.parse(directCharge.createdAt), 15 * 60_000);
    const concepts = (await buyer.call('/api/account/charges')).value.map((item) => item.charge.concept);
    assert.ok(concepts.includes('Envío a domicilio') && concepts.includes('Quesadillas (3)'));

    // Directorio para iniciar chats: el cliente ve dónde ya tiene solicitudes/chat; la búsqueda encuentra por nombre sin acentos.
    const known = (await buyer.call('/api/account/merchants')).value;
    assert.deepEqual(known.map((item) => [item.name, item.history, item.conversationId === conv.id]), [['Tacos Chat', true, true]]);
    assert.deepEqual(Object.keys(known[0]).sort(), ['conversationId', 'history', 'name', 'own', 'slug']);
    assert.equal((await stranger.call('/api/account/merchants')).value.length, 0);
    assert.equal((await stranger.call('/api/account/merchants?q=tacos%20chat')).value[0].slug, slug);
    assert.equal((await stranger.call('/api/account/merchants?q=t')).value.length, 0);
    // El dueño puede abrir un chat con su propio comercio para probarlo como cliente.
    assert.equal((await owner.call('/api/account/merchants')).value[0].own, true);
    assert.equal((await owner.call('/api/account/conversations', 'POST', { slug })).status, 201);
  } finally {
    await app.close();
  }
});
