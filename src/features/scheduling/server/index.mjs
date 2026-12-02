import { randomUUID } from 'node:crypto';
import { fail } from '../../../platform/server/http.mjs';
import { wallTimeToUtc, addDateDays } from '../../../platform/time.ts';
import { hasCapacity, transitions } from '../contracts/index.ts';
export async function schedulingService(db) {
    if (db.dialect === 'sqlite')
        await db.exec(`CREATE TABLE IF NOT EXISTS calendar_resources (id TEXT PRIMARY KEY,merchant_id TEXT NOT NULL,data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS calendar_resources_merchant ON calendar_resources(merchant_id);
    CREATE TABLE IF NOT EXISTS calendar_appointments (id TEXT PRIMARY KEY,merchant_id TEXT NOT NULL,buyer_id TEXT,resource_id TEXT NOT NULL REFERENCES calendar_resources(id),start_at TEXT NOT NULL,end_at TEXT NOT NULL,status TEXT NOT NULL,version INTEGER NOT NULL,data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS calendar_by_resource ON calendar_appointments(merchant_id,resource_id,start_at,end_at);
    CREATE INDEX IF NOT EXISTS calendar_by_buyer ON calendar_appointments(buyer_id);
    CREATE TABLE IF NOT EXISTS calendar_history (appointment_id TEXT NOT NULL,version INTEGER NOT NULL,changed_at TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(appointment_id,version));`);
    const resources = async (merchantId) => (await db.prepare("SELECT data FROM calendar_resources WHERE merchant_id=$1 ORDER BY record_order").all(merchantId)).map((row) => JSON.parse(row.data));
    const list = async (merchantId) => (await db.prepare("SELECT data FROM calendar_appointments WHERE merchant_id=$1 ORDER BY start_at").all(merchantId)).map((row) => JSON.parse(row.data));
    async function get(merchantId, id) { const row = await db.prepare("SELECT data FROM calendar_appointments WHERE merchant_id=$1 AND id=$2").get(merchantId, id); if (!row)
        fail(404, 'Cita no encontrada.'); return JSON.parse(row.data); }
    async function save(event) { await db.prepare("INSERT INTO calendar_appointments VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(id) DO UPDATE SET buyer_id=excluded.buyer_id,resource_id=excluded.resource_id,start_at=excluded.start_at,end_at=excluded.end_at,status=excluded.status,version=excluded.version,data=excluded.data").run(event.id, event.merchantId, event.buyerId, event.resourceId, event.startAt, event.endAt, event.status, event.version, JSON.stringify(event)); await db.prepare("INSERT INTO calendar_history VALUES ($1,$2,$3,$4)").run(event.id, event.version, new Date().toISOString(), JSON.stringify(event)); }
    async function resource(merchantId, input) {
        if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 80 || !Number.isInteger(input.capacity) || input.capacity < 1 || input.capacity > 50)
            fail(400, 'Escribe un nombre y una capacidad de 1 a 50.');
        const value = { id: randomUUID(), merchantId, name: input.name.trim(), capacity: input.capacity };
        await db.prepare("INSERT INTO calendar_resources VALUES ($1,$2,$3)").run(value.id, merchantId, JSON.stringify(value));
        return value;
    }
    return { resources, list, get, resource,
        async history(merchantId, id) { await get(merchantId, id); return (await db.prepare("SELECT version,changed_at AS \"changedAt\",data FROM calendar_history WHERE appointment_id=$1 ORDER BY version DESC").all(id)).map((row) => { const event = JSON.parse(row.data); return { version: row.version, changedAt: row.changedAt, startAt: event.startAt, endAt: event.endAt, timeZone: event.timeZone, status: event.status }; }); },
        async ensurePrimary(merchantId) { await db.lock('calendar:' + merchantId); if (!(await resources(merchantId)).length)
            await resource(merchantId, { name: 'Agenda principal', capacity: 1 }); },
        async personal(userId) { return (await db.prepare("SELECT data FROM calendar_appointments WHERE buyer_id=$1 ORDER BY start_at").all(userId)).map((row) => ({ ...JSON.parse(row.data), notes: '' })); },
        async create(merchantId, input, timeZone) {
            await db.lock('calendar:' + merchantId);
            const target = (await resources(merchantId)).find((item) => item.id === input.resourceId);
            if (!target)
                fail(400, 'Selecciona un recurso del comercio.');
            if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 120 || typeof input.customer !== 'string' || input.customer.length > 80 || !Number.isInteger(input.durationMinutes) || input.durationMinutes < 5 || input.durationMinutes > 480 || !['appointment', 'block'].includes(input.kind) || !['pending', 'confirmed'].includes(input.status) || typeof input.notes !== 'string' || input.notes.length > 1000)
                fail(400, 'Revisa título, cliente, duración y notas.');
            if (typeof input.startLocal !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(input.startLocal))
                fail(400, 'Introduce una fecha y hora válidas.');
            const count = input.repeatCount ?? 1;
            if (!Number.isInteger(count) || count < 1 || count > 12)
                fail(400, 'Se permiten de 1 a 12 citas semanales.');
            const seriesId = count > 1 ? randomUUID() : null;
            const result = [];
            for (let index = 0; index < count; index++) {
                let startAt;
                try {
                    startAt = wallTimeToUtc(addDateDays(input.startLocal, index * 7) + input.startLocal.slice(10), timeZone);
                }
                catch (error) {
                    fail(400, error.message);
                }
                const endAt = new Date(Date.parse(startAt) + input.durationMinutes * 60000).toISOString();
                if (Date.parse(startAt) < Date.now() - 366 * 86400000 || Date.parse(endAt) > Date.now() + 731 * 86400000)
                    fail(400, 'Elige una fecha entre el año anterior y los próximos dos años.');
                if (!hasCapacity((await list(merchantId)).filter((item) => item.resourceId === target.id), startAt, endAt, target.capacity, input.kind === 'block'))
                    fail(409, 'El horario ya no tiene capacidad. Elige otra hora o recurso.');
                const event = { id: randomUUID(), merchantId, buyerId: input.kind === 'block' ? null : input.buyerId || null, resourceId: target.id, title: input.title.trim(), customer: input.kind === 'block' ? '' : input.customer.trim(), startAt, endAt, timeZone, status: input.kind === 'block' ? 'confirmed' : input.status, kind: input.kind, notes: input.notes.trim(), version: 1, seriesId, chargeId: input.kind === 'block' ? null : input.chargeId || null };
                await save(event);
                result.push(event);
            }
            return result;
        },
        async update(merchantId, id, input, userId = null) {
            await db.lock('calendar:' + merchantId);
            const previous = await get(merchantId, id);
            if (userId && previous.buyerId !== userId)
                fail(404, 'Cita no encontrada.');
            if (input.version !== previous.version)
                fail(409, 'La cita cambió. Actualiza el calendario antes de continuar.');
            const status = input.status ?? previous.status;
            if (previous.kind === 'block' && status !== previous.status && status !== 'cancelled')
                fail(409, 'Un bloqueo solo se puede reprogramar o cancelar.');
            if (status !== previous.status && !transitions[previous.status].includes(status))
                fail(409, 'La transición de estado no está permitida.');
            if (userId && (!['pending', 'confirmed'].includes(previous.status) || ![previous.status, 'pending', 'cancelled'].includes(status)))
                fail(403, 'Solo puedes reprogramar o cancelar una cita pendiente o confirmada.');
            if (!transitions[previous.status].length)
                fail(409, 'Esta cita ya está cerrada y conserva su historial.');
            const event = { ...previous, status, version: previous.version + 1 };
            if (input.startLocal !== undefined) {
                if (!['pending', 'confirmed'].includes(previous.status) || status === 'cancelled')
                    fail(409, 'No se puede reprogramar esta cita.');
                const minutes = input.durationMinutes ?? Math.round((Date.parse(previous.endAt) - Date.parse(previous.startAt)) / 60000);
                if (!Number.isInteger(minutes) || minutes < 5 || minutes > 480)
                    fail(400, 'Duración inválida.');
                try {
                    event.startAt = wallTimeToUtc(input.startLocal, previous.timeZone);
                }
                catch (error) {
                    fail(400, error.message);
                }
                event.endAt = new Date(Date.parse(event.startAt) + minutes * 60000).toISOString();
                if (Date.parse(event.startAt) < Date.now() - 366 * 86400000 || Date.parse(event.endAt) > Date.now() + 731 * 86400000)
                    fail(400, 'La fecha está fuera del intervalo disponible.');
                if (userId)
                    event.status = 'pending';
                const target = (await resources(merchantId)).find((item) => item.id === event.resourceId);
                if (!hasCapacity((await list(merchantId)).filter((item) => item.id !== id && item.resourceId === event.resourceId), event.startAt, event.endAt, target.capacity, event.kind === 'block'))
                    fail(409, 'El horario ya no tiene capacidad. Elige otra hora.');
            }
            await save(event);
            return event;
        },
    };
}
import { moduleTransfer } from '../../../platform/server/transfer.mjs';
export const transfer = moduleTransfer(["calendar_resources","calendar_appointments","calendar_history"]);
