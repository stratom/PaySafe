import { randomBytes, randomUUID } from 'node:crypto';
import { createCharge, cancelCharge, chargeStatus, balanceAmount, paidAmount } from '../contracts/index.ts';
import { fail } from '../../../platform/server/http.mjs';
export async function paymentsService(db) {
    if (db.dialect === 'sqlite')
        await db.exec(`CREATE TABLE IF NOT EXISTS payment_charges (id TEXT PRIMARY KEY,merchant_id TEXT NOT NULL,buyer_user_id TEXT,public_token TEXT NOT NULL UNIQUE,data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS charges_by_merchant ON payment_charges(merchant_id);
    CREATE INDEX IF NOT EXISTS charges_by_buyer ON payment_charges(buyer_user_id);
    CREATE TABLE IF NOT EXISTS payment_movements (id TEXT PRIMARY KEY,merchant_id TEXT NOT NULL,charge_id TEXT NOT NULL REFERENCES payment_charges(id),data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS movements_by_merchant ON payment_movements(merchant_id);`);
    async function state(merchantId) { return { version: 2, charges: (await db.prepare("SELECT data FROM payment_charges WHERE merchant_id=$1 ORDER BY record_order DESC").all(merchantId)).map((row) => JSON.parse(row.data)), movements: (await db.prepare("SELECT data FROM payment_movements WHERE merchant_id=$1 ORDER BY record_order DESC").all(merchantId)).map((row) => JSON.parse(row.data)), selectedId: null }; }
    async function requireCharge(merchantId, id) { const charge = (await state(merchantId)).charges.find((item) => item.id === id); if (!charge)
        fail(404, 'Cobro no encontrado.'); return charge; }
    return { state, requireCharge,
        validate(input) { try {
            createCharge({ version: 2, charges: [], movements: [], selectedId: null }, input);
        }
        catch (error) {
            fail(400, error.message);
        } },
        async buyerIds(merchantId) { return (await db.prepare("SELECT DISTINCT buyer_user_id AS id FROM payment_charges WHERE merchant_id=$1 AND buyer_user_id IS NOT NULL").all(merchantId)).map((row) => row.id); },
        async buyerOf(merchantId, id) { const row = await db.prepare("SELECT buyer_user_id AS id FROM payment_charges WHERE merchant_id=$1 AND id=$2").get(merchantId, id); if (!row)
            fail(404, 'Cobro no encontrado.'); return row.id; },
        async create(merchantId, input, buyerUserId = null) {
            let result;
            try {
                result = createCharge(await state(merchantId), input, Date.now(), randomUUID());
            }
            catch (error) {
                fail(400, error.message);
            }
            const charge = { ...result.charges[0], publicToken: randomBytes(32).toString('base64url') };
            await db.prepare("INSERT INTO payment_charges VALUES ($1,$2,$3,$4,$5)").run(charge.id, merchantId, buyerUserId, charge.publicToken, JSON.stringify(charge));
            return charge;
        },
        async cancel(merchantId, id) {
            let next;
            try {
                next = cancelCharge(await state(merchantId), id);
            }
            catch (error) {
                fail(400, error.message);
            }
            const charge = next.charges.find((item) => item.id === id);
            await db.prepare("UPDATE payment_charges SET data=$1 WHERE id=$2 AND merchant_id=$3").run(JSON.stringify(charge), id, merchantId);
            return await state(merchantId);
        },
        async buyerCharges(userId) { return await Promise.all((await db.prepare("SELECT merchant_id AS \"merchantId\",data FROM payment_charges WHERE buyer_user_id=$1 ORDER BY record_order DESC").all(userId)).map(async (row) => { const charge = JSON.parse(row.data); const current = await state(row.merchantId); return { merchantId: row.merchantId, charge, status: chargeStatus(charge, current.movements), balanceCents: balanceAmount(charge, current.movements) }; })); },
        async buyerMovements(userId) {
            return (await db.prepare("SELECT c.merchant_id AS \"merchantId\",c.data AS charge,m.data AS movement FROM payment_movements m JOIN payment_charges c ON c.id=m.charge_id AND c.merchant_id=m.merchant_id WHERE c.buyer_user_id=$1 ORDER BY m.record_order DESC").all(userId)).map((row) => ({ merchantId: row.merchantId, charge: JSON.parse(row.charge), movement: JSON.parse(row.movement) }));
        },
        async publicCharge(token) {
            const row = await db.prepare("SELECT merchant_id AS \"merchantId\",data FROM payment_charges WHERE public_token=$1").get(token);
            if (!row)
                fail(404, 'Cobro no disponible.');
            const charge = JSON.parse(row.data);
            const current = await state(row.merchantId);
            return { merchantId: row.merchantId, charge: { id: charge.id, reference: charge.reference, customer: charge.customer, concept: charge.concept, amountCents: charge.amountCents, expiresAt: charge.expiresAt }, status: chargeStatus(charge, current.movements), balanceCents: balanceAmount(charge, current.movements), receivedCents: paidAmount(charge, current.movements) };
        },
    };
}
import { moduleTransfer } from '../../../platform/server/transfer.mjs';
export const transfer = moduleTransfer(["payment_charges","payment_movements"]);
