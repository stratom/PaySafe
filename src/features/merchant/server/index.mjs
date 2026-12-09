import { randomUUID } from 'node:crypto';
import { initialSettings, isMerchantSettings } from '../contracts/index.ts';
import { fail } from '../../../platform/server/http.mjs';
export async function merchantService(db) {
    if (db.dialect === 'sqlite')
        await db.exec('CREATE TABLE IF NOT EXISTS merchant_profiles (id TEXT PRIMARY KEY,slug TEXT NOT NULL UNIQUE,settings TEXT NOT NULL);');
    async function get(id) { const row = await db.prepare("SELECT settings FROM merchant_profiles WHERE id=$1").get(id); if (!row)
        fail(404, 'Comercio no encontrado.'); return JSON.parse(row.settings); }
    async function context(id) { const settings = await get(id); return { name: settings.name, slug: settings.slug, expiryMinutes: settings.expiryMinutes, timeZone: settings.timeZone, messageTemplate: settings.messageTemplate }; }
    return { get, context, ids: async () => (await db.prepare("SELECT id FROM merchant_profiles").all()).map((row) => row.id),
        async create(user, input) {
            if (typeof input.name !== 'string' || !input.name.trim() || input.name.trim().length > 80)
                fail(400, 'Escribe un nombre comercial de hasta 80 caracteres.');
            const id = randomUUID();
            const prefix = input.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 45) || 'comercio';
            const settings = { ...initialSettings, name: input.name.trim(), email: user.email, slug: `${prefix}-${id.slice(0, 8)}`, city: '' };
            await db.prepare("INSERT INTO merchant_profiles VALUES ($1,$2,$3)").run(id, settings.slug, JSON.stringify(settings));
            return id;
        },
        async save(id, input) {
            const next = Object.fromEntries(Object.keys(initialSettings).map((key) => [key, input[key]]));
            if (!isMerchantSettings(next) || next.slug.length > 70)
                fail(400, 'Configuración inválida. Revisa los campos.');
            try {
                await db.prepare("UPDATE merchant_profiles SET slug=$1,settings=$2 WHERE id=$3").run(next.slug, JSON.stringify(next), id);
            }
            catch (error) {
                if (await db.prepare("SELECT id FROM merchant_profiles WHERE slug=$1 AND id!=$2").get(next.slug, id))
                    fail(409, 'Ese enlace ya pertenece a otro comercio.');
                throw error;
            }
            return await get(id);
        },
        /** Directorio mínimo (nombre y slug, lo mismo que ya muestra /business/:slug): por ids o por nombre. */
        async directory({ ids = [], query = '', limit = 20 } = {}) {
            const normalize = (value) => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
            const term = normalize(query);
            const wanted = new Set(ids);
            const rows = await db.prepare("SELECT id,settings FROM merchant_profiles ORDER BY record_order").all();
            const result = [];
            for (const row of rows) {
                const settings = typeof row.settings === 'string' ? JSON.parse(row.settings) : row.settings;
                if (term ? normalize(settings.name).includes(term) || normalize(settings.slug).includes(term) : wanted.has(row.id))
                    result.push({ id: row.id, name: settings.name, slug: settings.slug });
                if (result.length >= limit) break;
            }
            return result;
        },
        async bySlug(slug) { const row = await db.prepare("SELECT id FROM merchant_profiles WHERE slug=$1").get(slug); if (!row)
            fail(404, 'Comercio no encontrado.'); return { id: row.id, ...await context(row.id) }; },
    };
}
import { moduleTransfer } from '../../../platform/server/transfer.mjs';
export const transfer = moduleTransfer(["merchant_profiles"]);
