export async function sharingService(db) {
    if (db.dialect === 'sqlite')
        await db.exec('CREATE TABLE IF NOT EXISTS whatsapp_shares (merchant_id TEXT NOT NULL,charge_id TEXT NOT NULL,shared_at TEXT NOT NULL,PRIMARY KEY(merchant_id,charge_id));');
    const list = async (merchantId) => ({ version: 2, shares: await db.prepare("SELECT charge_id AS \"chargeId\",shared_at AS \"sharedAt\",'operator' AS method FROM whatsapp_shares WHERE merchant_id=$1").all(merchantId) });
    return { list, async mark(merchantId, chargeId) { await db.prepare("INSERT INTO whatsapp_shares VALUES ($1,$2,$3) ON CONFLICT(merchant_id,charge_id) DO UPDATE SET shared_at=excluded.shared_at").run(merchantId, chargeId, new Date().toISOString()); return await list(merchantId); } };
}
import { moduleTransfer } from '../../../platform/server/transfer.mjs';
export const transfer = moduleTransfer(["whatsapp_shares"]);
