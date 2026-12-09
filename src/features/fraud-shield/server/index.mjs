import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { fail } from '../../../platform/server/http.mjs';
import { defaultGuardianRules, assessDraft, guardianObservations } from '../contracts/index.ts';
const hash = (value) => createHash('sha256').update(value).digest('hex');
export async function guardianService(db) {
    if (db.dialect === 'sqlite')
        await db.exec(`CREATE TABLE IF NOT EXISTS guardian_rules (merchant_id TEXT PRIMARY KEY,data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS guardian_audit (id TEXT PRIMARY KEY,merchant_id TEXT NOT NULL,actor_id TEXT,action TEXT NOT NULL,rule_version INTEGER NOT NULL,created_at TEXT NOT NULL,details TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS guardian_audit_merchant ON guardian_audit(merchant_id,created_at);
    CREATE TABLE IF NOT EXISTS guardian_reviews (id TEXT PRIMARY KEY,merchant_id TEXT NOT NULL,charge_id TEXT NOT NULL,rule_version INTEGER NOT NULL,actor_id TEXT NOT NULL,reviewed_at TEXT NOT NULL,note TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS guardian_challenges (token_hash TEXT PRIMARY KEY,merchant_id TEXT NOT NULL,actor_id TEXT NOT NULL,fingerprint TEXT NOT NULL,rule_version INTEGER NOT NULL,expires_at INTEGER NOT NULL,consumed_at INTEGER);`);
    const rules = async (merchantId) => { const row = await db.prepare("SELECT data FROM guardian_rules WHERE merchant_id=$1").get(merchantId); return row ? JSON.parse(row.data) : { ...defaultGuardianRules }; };
    async function audit(merchantId, actorId, action, version, details) { await db.prepare("INSERT INTO guardian_audit VALUES ($1,$2,$3,$4,$5,$6,$7)").run(randomUUID(), merchantId, actorId, action, version, new Date().toISOString(), details); }
    async function alert(merchantId, charge, configuration) {
        const reasons = guardianObservations(charge, configuration);
        if (!reasons.length)
            return null;
        const id = hash(JSON.stringify([merchantId, charge.id, charge.amountCents, charge.paidCents, charge.expiresAt, configuration.version, reasons.map((item) => item.code)]));
        const review = await db.prepare("SELECT reviewed_at FROM guardian_reviews WHERE merchant_id=$1 AND id=$2").get(merchantId, id);
        return { id, chargeId: charge.id, reference: charge.reference, customer: charge.customer, amountCents: charge.amountCents, reasons, ruleVersion: configuration.version, status: review ? 'reviewed' : 'open', ...(review ? { reviewedAt: review.reviewed_at } : {}) };
    }
    return { rules,
        async dashboard(merchantId, charges, showAudit = false) { const configuration = await rules(merchantId); return { rules: configuration, alerts: (await Promise.all(charges.map(async (charge) => await alert(merchantId, charge, configuration)))).filter(Boolean), totalChecked: charges.length, audit: showAudit ? await db.prepare("SELECT id,action,created_at AS \"createdAt\",details,rule_version AS \"ruleVersion\" FROM guardian_audit WHERE merchant_id=$1 ORDER BY record_order DESC LIMIT 100").all(merchantId) : [] }; },
        async saveRules(merchantId, actorId, input) {
            await db.lock('merchant:' + merchantId);
            const current = await rules(merchantId);
            if (input.version !== current.version)
                fail(409, 'Las reglas cambiaron. Actualiza antes de guardar.');
            if (![input.reviewAboveCents, input.denyAboveCents, input.burstLimit, input.windowMinutes].every(Number.isSafeInteger) || input.reviewAboveCents < 1 || input.denyAboveCents < input.reviewAboveCents || input.denyAboveCents > 999999999 || input.burstLimit < 1 || input.burstLimit > 1000 || input.windowMinutes < 1 || input.windowMinutes > 1440)
                fail(400, 'Revisa los umbrales, la frecuencia y el periodo.');
            const next = { version: current.version + 1, reviewAboveCents: input.reviewAboveCents, denyAboveCents: input.denyAboveCents, burstLimit: input.burstLimit, windowMinutes: input.windowMinutes };
            await db.prepare("INSERT INTO guardian_rules VALUES ($1,$2) ON CONFLICT(merchant_id) DO UPDATE SET data=excluded.data").run(merchantId, JSON.stringify(next));
            await audit(merchantId, actorId, 'Reglas actualizadas', next.version, `Umbral ${next.reviewAboveCents} centavos; límite ${next.denyAboveCents} centavos; frecuencia ${next.burstLimit}/${next.windowMinutes} min.`);
            return next;
        },
        async review(merchantId, actorId, charge, input) {
            await db.lock('merchant:' + merchantId);
            const observation = await alert(merchantId, charge, await rules(merchantId));
            if (!observation || observation.id !== input.alertId || observation.ruleVersion !== input.version)
                fail(409, 'La evaluación cambió. Actualiza Guardián antes de revisarla.');
            if (typeof input.note !== 'string' || !input.note.trim() || input.note.length > 500)
                fail(400, 'Escribe una nota de revisión de hasta 500 caracteres.');
            const result = await db.prepare("INSERT INTO guardian_reviews VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO NOTHING").run(observation.id, merchantId, charge.id, observation.ruleVersion, actorId, new Date().toISOString(), input.note.trim());
            if (result.changes)
                await audit(merchantId, actorId, 'Alerta revisada', observation.ruleVersion, `${charge.reference}: ${input.note.trim()}`);
            return { ...observation, status: 'reviewed' };
        },
        async authorize(merchantId, actorId, input, recentCount) {
            const configuration = await rules(merchantId);
            const assessment = assessDraft(input.amountCents, configuration, recentCount);
            const fingerprint = hash(JSON.stringify([merchantId, actorId ?? 'guest', input.customer, input.phone, input.concept, input.amountCents, input.channel, input.expiresInMinutes]));
            if (assessment.decision === 'ALLOW') {
                await audit(merchantId, actorId, 'Solicitud evaluada', configuration.version, 'Sin alertas en las reglas locales.');
                return { allowed: true };
            }
            if (assessment.decision === 'DENY') {
                await audit(merchantId, actorId, 'Solicitud detenida', configuration.version, assessment.reasons.map((item) => item.message).join(' '));
                return { allowed: false, denied: true, message: assessment.reasons.map((item) => item.message).join(' ') };
            }
            if (typeof input.guardianToken === 'string') {
                const row = await db.prepare("SELECT * FROM guardian_challenges WHERE token_hash=$1").get(hash(input.guardianToken));
                if (!row || row.merchant_id !== merchantId || row.actor_id !== (actorId ?? 'guest') || row.fingerprint !== fingerprint || row.rule_version !== configuration.version || row.expires_at <= Date.now() || row.consumed_at)
                    fail(409, 'La confirmación venció o los datos cambiaron. Vuelve a enviar la solicitud.');
                await db.prepare("UPDATE guardian_challenges SET consumed_at=$1 WHERE token_hash=$2 AND consumed_at IS NULL").run(Date.now(), hash(input.guardianToken));
                await audit(merchantId, actorId, 'Importe confirmado', configuration.version, 'El solicitante confirmó los datos de la evaluación vigente.');
                return { allowed: true };
            }
            await db.prepare("DELETE FROM guardian_challenges WHERE expires_at<=$1").run(Date.now());
            const token = randomBytes(32).toString('base64url');
            await db.prepare("INSERT INTO guardian_challenges VALUES ($1,$2,$3,$4,$5,$6,NULL)").run(hash(token), merchantId, actorId ?? 'guest', fingerprint, configuration.version, Date.now() + 300000);
            await audit(merchantId, actorId, 'Confirmación requerida', configuration.version, assessment.reasons.map((item) => item.message).join(' '));
            return { allowed: false, token, message: assessment.reasons.map((item) => item.message).join(' ') };
        },
    };
}
/** Intentos fallidos por clave (p. ej. referencia) en una ventana; solo cuentan los fallos (docs/guardian.md §6.3). */
export function failedAttempts(limit = 5, windowMs = 15 * 60_000) {
    const buckets = new Map();
    const current = (key, now) => { const entry = buckets.get(key); return entry && entry.until > now ? entry : null; };
    return {
        blocked(key, now = Date.now()) { return (current(key, now)?.count ?? 0) >= limit; },
        fail(key, now = Date.now()) {
            if (buckets.size > 5000) for (const [id, entry] of buckets) if (entry.until <= now) buckets.delete(id);
            const entry = current(key, now) ?? { count: 0, until: now + windowMs };
            entry.count++; buckets.set(key, entry);
        },
    };
}
import { moduleTransfer } from '../../../platform/server/transfer.mjs';
export const transfer = moduleTransfer(["guardian_rules","guardian_audit","guardian_reviews","guardian_challenges"]);
