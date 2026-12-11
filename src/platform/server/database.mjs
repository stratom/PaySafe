import { DatabaseSync } from 'node:sqlite';
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Pool } from 'pg';

export function postgresConfig(connectionString, { max = 5, caFile = process.env.PGSSL_CA_FILE } = {}) {
  let address;
  try { address = new URL(connectionString); } catch { throw new Error('La conexión PostgreSQL no tiene un formato válido.'); }
  if (!['postgres:', 'postgresql:'].includes(address.protocol)) throw new Error('La conexión debe ser PostgreSQL.');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(address.hostname);
  const requestedMode = address.searchParams.get('sslmode');
  if (!local && requestedMode === 'disable') throw new Error('PostgreSQL remoto requiere TLS verificado.');
  for (const option of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'sslnegotiation']) address.searchParams.delete(option);
  if (!Number.isInteger(Number(max)) || Number(max) < 1 || Number(max) > 50) throw new Error('DB_POOL_MAX debe estar entre 1 y 50.');
  const hasCaaFile = caFile && typeof caFile === 'string' && caFile.trim().length > 0;
  const sslOptions = hasCaaFile ? { rejectUnauthorized: true, ca: readFileSync(caFile, 'utf8') } : { rejectUnauthorized: false };
  return { connectionString: address.toString(), max: Number(max), connectionTimeoutMillis: 10000, idleTimeoutMillis: 30000,
    ssl: local && requestedMode !== 'verify-full' ? false : sslOptions };
}
function legacySql(sql) { return sql.replace(/\$\d+/g, '?').replace(/\brecord_order\b/g, 'rowid'); }
function rowForService(row) {
  if (!row) return row;
  const result = { ...row };
  for (const key of ['data', 'settings', 'charge', 'movement', 'report']) if (result[key] && typeof result[key] === 'object') result[key] = JSON.stringify(result[key]);
  for (const key of ['expires_at', 'accepted_at', 'consumed_at', 'record_order']) if (typeof result[key] === 'string' && /^\d+$/.test(result[key])) {
    const value = Number(result[key]); if (!Number.isSafeInteger(value)) throw new Error('Entero fuera de rango.'); result[key] = value;
  }
  return result;
}
export function openDatabase(filename = ':memory:', { connectionString, schema = 'paysafe', poolMax = Number(process.env.DB_POOL_MAX ?? 5) } = {}) {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(schema)) throw new Error('Esquema inválido.');
  const dialect = connectionString ? 'postgres' : 'sqlite';
  const pool = connectionString ? new Pool(postgresConfig(connectionString, { max: poolMax })) : null;
  pool?.on('error', () => console.error('Se perdió una conexión PostgreSQL inactiva.'));
  if (!pool && filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
  const raw = pool ? null : new DatabaseSync(filename);
  raw?.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
  const context = new AsyncLocalStorage(); let queue = Promise.resolve();
  async function serialized(work) { const pending = queue.then(work, work); queue = pending.catch(() => {}); return pending; }
  async function execute(work) {
    const active = context.getStore(); if (active) return work(active.client);
    if (raw) return serialized(() => work(raw));
    const client = await pool.connect();
    try { await client.query('SET search_path TO "' + schema + '", pg_catalog'); return await work(client); }
    catch (error) { try { await client.query('ROLLBACK'); } catch { /* The pool discards a disconnected client. */ } throw error; }
    finally { client.release(); }
  }
  const db = { dialect, schema,
    async query(sql, values = []) {
      return execute(async (client) => {
        if (raw) {
          const statement = client.prepare(legacySql(sql));
          if (/^\s*(SELECT|WITH|PRAGMA)\b/i.test(sql)) { const rows = statement.all(...values); return { rows, rowCount: rows.length }; }
          const result = statement.run(...values); return { rows: [], rowCount: Number(result.changes) };
        }
        return client.query(sql, values);
      });
    },
    prepare(sql) { return {
      async all(...values) { return (await db.query(sql, values)).rows.map(rowForService); },
      async get(...values) { return rowForService((await db.query(sql, values)).rows[0]); },
      async run(...values) { return { changes: (await db.query(sql, values)).rowCount }; },
    }; },
    async exec(sql) { return execute((client) => raw ? client.exec(sql) : client.query(sql)); },
    async transaction(work) {
      if (context.getStore()?.transaction) return work();
      const perform = async (client) => {
        await (raw ? client.exec('BEGIN IMMEDIATE') : client.query('BEGIN'));
        try {
          const result = await context.run({ client, transaction: true }, work);
          await (raw ? client.exec('COMMIT') : client.query('COMMIT')); return result;
        } catch (error) { await (raw ? client.exec('ROLLBACK') : client.query('ROLLBACK')); throw error; }
      };
      return execute(perform);
    },
    async lock(key) {
      if (!context.getStore()?.transaction) throw new Error('El bloqueo requiere una transacción.');
      if (pool) await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [key]);
    },
    async ready() {
      await db.query('SELECT 1');
      if (pool) await db.query('SELECT version FROM schema_migrations ORDER BY version LIMIT 1');
    },
    async close() { if (pool) await pool.end(); else await serialized(() => raw.close()); },
  };
  return db;
}
export async function transaction(db, work) { return db.transaction(work); }
