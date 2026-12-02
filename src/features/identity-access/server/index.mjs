import { randomBytes, randomUUID, scrypt, createHash, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { fail } from '../../../platform/server/http.mjs';
import { registrationError } from '../contracts/index.ts';
const derive = promisify(scrypt);
const digest = (value) => createHash('sha256').update(value).digest('hex');
const cookieName = 'paysafe_session';
const duration = 12 * 60 * 60 * 1000;
const safeUser = (user) => ({ id: user.id, name: user.name, email: user.email, emailVerified: false });
export async function identityService(db, { secure = false } = {}) {
    if (db.dialect === 'sqlite')
        await db.exec(`CREATE TABLE IF NOT EXISTS access_users (id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT NOT NULL UNIQUE,salt TEXT NOT NULL,password_hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS access_sessions (token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES access_users(id),expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS access_memberships (user_id TEXT NOT NULL REFERENCES access_users(id),merchant_id TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('owner','admin','operator')),PRIMARY KEY(user_id,merchant_id));
    CREATE INDEX IF NOT EXISTS memberships_by_merchant ON access_memberships(merchant_id);
    CREATE TABLE IF NOT EXISTS access_invitations (token_hash TEXT PRIMARY KEY,merchant_id TEXT NOT NULL,email TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('admin','operator')),expires_at INTEGER NOT NULL,accepted_at INTEGER);`);
    let hashing = 0;
    async function guardedHash(password, salt) {
        if (hashing >= 4)
            fail(429, 'Intenta de nuevo en unos segundos.');
        hashing++;
        try {
            return Buffer.from(await derive(password, salt, 64, { N: 65536, r: 8, p: 1, maxmem: 96 * 1024 * 1024 }));
        }
        finally {
            hashing--;
        }
    }
    function cookie(res, token, expires = new Date(Date.now() + duration)) { res.setHeader('Set-Cookie', `${cookieName}=${token}; HttpOnly; SameSite=Lax; Path=/; Expires=${expires.toUTCString()}${secure ? '; Secure' : ''}`); }
    async function issue(res, userId) {
        const token = randomBytes(32).toString('base64url');
        await db.prepare("DELETE FROM access_sessions WHERE expires_at<=$1").run(Date.now());
        await db.prepare("INSERT INTO access_sessions VALUES ($1,$2,$3)").run(digest(token), userId, Date.now() + duration);
        cookie(res, token);
    }
    function tokenFrom(req) { return (req.headers.cookie ?? '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1) ?? ''; }
    async function current(req) {
        const token = tokenFrom(req);
        if (!/^[\w-]{43}$/.test(token))
            return null;
        const user = await db.prepare("SELECT u.id,u.name,u.email FROM access_sessions s JOIN access_users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>$2").get(digest(token), Date.now());
        return user ? safeUser(user) : null;
    }
    async function requireUser(req) { return await current(req) ?? fail(401, 'Inicia sesión para continuar.'); }
    async function requireMember(userId, merchantId, roles = ['owner', 'admin', 'operator']) {
        const member = await db.prepare("SELECT role FROM access_memberships WHERE user_id=$1 AND merchant_id=$2").get(userId, merchantId);
        if (!member || !roles.includes(member.role))
            fail(403, 'No tienes permiso para acceder a este comercio o acción.');
        return member;
    }
    return { current, requireUser, requireMember,
        async userById(id) { const user = await db.prepare('SELECT id,name,email FROM access_users WHERE id=$1').get(id); if (!user) fail(404, 'Cuenta no encontrada.'); return safeUser(user); },
        async publicUsers(ids) { return (await Promise.all([...new Set(ids)].map(async (id) => await db.prepare("SELECT id,name FROM access_users WHERE id=$1").get(id)))).filter(Boolean); },
        async register(input, res) {
            const name = typeof input.name === 'string' ? input.name.trim() : '';
            const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
            const password = typeof input.password === 'string' ? input.password : '';
            const error = registrationError({ name, email, password });
            if (error)
                fail(400, error);
            const salt = randomBytes(16).toString('hex');
            const hash = await guardedHash(password, salt);
            const id = randomUUID();
            try {
                await db.prepare("INSERT INTO access_users VALUES ($1,$2,$3,$4,$5)").run(id, name, email, salt, hash.toString('hex'));
            }
            catch (error) {
                if (await db.prepare("SELECT id FROM access_users WHERE email=$1").get(email))
                    fail(409, 'Ya existe una cuenta con ese correo.');
                throw error;
            }
            await issue(res, id);
            return { id, name, email, emailVerified: false };
        },
        async login(input, res) {
            const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
            const password = typeof input.password === 'string' && input.password.length <= 128 ? input.password : '';
            const user = await db.prepare("SELECT * FROM access_users WHERE email=$1").get(email);
            const hash = await guardedHash(password, user?.salt ?? '00000000000000000000000000000000');
            if (!timingSafeEqual(hash, user ? Buffer.from(user.password_hash, 'hex') : Buffer.alloc(64)) || !user)
                fail(401, 'Correo o contraseña incorrectos.');
            await issue(res, user.id);
            return safeUser(user);
        },
        async logout(req, res) { await db.prepare("DELETE FROM access_sessions WHERE token_hash=$1").run(digest(tokenFrom(req))); cookie(res, '', new Date(0)); },
        async memberships(userId) { return await db.prepare("SELECT merchant_id AS \"merchantId\",role FROM access_memberships WHERE user_id=$1 ORDER BY record_order").all(userId); },
        async addOwner(userId, merchantId) { await db.prepare("INSERT INTO access_memberships VALUES ($1,$2,'owner')").run(userId, merchantId); },
        async updateProfile(userId, input) { if (typeof input.name !== 'string' || !input.name.trim() || input.name.trim().length > 80)
            fail(400, 'Escribe un nombre válido.'); await db.prepare("UPDATE access_users SET name=$1 WHERE id=$2").run(input.name.trim(), userId); return safeUser(await db.prepare("SELECT * FROM access_users WHERE id=$1").get(userId)); },
        async members(merchantId) { return await db.prepare("SELECT u.id,u.name,u.email,m.role FROM access_memberships m JOIN access_users u ON u.id=m.user_id WHERE m.merchant_id=$1").all(merchantId); },
        async invite(merchantId, input) {
            const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !['admin', 'operator'].includes(input.role))
                fail(400, 'Revisa el correo y el rol de la invitación.');
            const token = randomBytes(32).toString('base64url');
            const expiresAt = Date.now() + 48 * 60 * 60 * 1000;
            await db.prepare("INSERT INTO access_invitations VALUES ($1,$2,$3,$4,$5,NULL)").run(digest(token), merchantId, email, input.role, expiresAt);
            return { token, expiresAt: new Date(expiresAt).toISOString() };
        },
        async accept(user, token) {
            const invitation = typeof token === 'string' && await db.prepare("SELECT * FROM access_invitations WHERE token_hash=$1").get(digest(token));
            if (!invitation || invitation.accepted_at || invitation.expires_at <= Date.now() || invitation.email !== user.email)
                fail(403, 'La invitación no está disponible para esta cuenta.');
            await db.prepare("INSERT INTO access_memberships VALUES ($1,$2,$3) ON CONFLICT(user_id,merchant_id) DO NOTHING").run(user.id, invitation.merchant_id, invitation.role);
            await db.prepare("UPDATE access_invitations SET accepted_at=$1 WHERE token_hash=$2").run(Date.now(), digest(token));
            return invitation.merchant_id;
        },
        async revoke(merchantId, memberId) {
            const member = await db.prepare("SELECT u.email,m.role FROM access_memberships m JOIN access_users u ON u.id=m.user_id WHERE m.merchant_id=$1 AND m.user_id=$2").get(merchantId, memberId);
            if (!member || member.role === 'owner')
                fail(400, 'No se puede retirar este acceso.');
            await db.prepare("DELETE FROM access_memberships WHERE merchant_id=$1 AND user_id=$2").run(merchantId, memberId);
            await db.prepare("UPDATE access_invitations SET expires_at=0 WHERE merchant_id=$1 AND email=$2 AND accepted_at IS NULL").run(merchantId, member.email);
        },
    };
}
import { moduleTransfer } from '../../../platform/server/transfer.mjs';
export const transfer = moduleTransfer(["access_users","access_sessions","access_memberships","access_invitations"]);
