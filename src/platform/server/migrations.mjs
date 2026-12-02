import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { transaction } from './database.mjs';
export async function migrate(db, directory = fileURLToPath(new URL('../../../supabase/migrations/', import.meta.url))) {
  if (db.dialect !== 'postgres') throw new Error('Las migraciones requieren PostgreSQL.');
  return transaction(db, async () => {
    await db.lock('paysafe:migrations');
    await db.exec('CREATE SCHEMA IF NOT EXISTS "' + db.schema + '"');
    await db.exec('CREATE TABLE IF NOT EXISTS "' + db.schema + '".schema_migrations (version TEXT PRIMARY KEY,checksum TEXT NOT NULL,applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
    const files = (await readdir(directory)).filter((name) => /^\d+_[a-z0-9_]+\.sql$/.test(name)).sort();
    for (const file of files) {
      const sql = await readFile(directory + '/' + file, 'utf8');
      const hash = createHash('sha256').update(sql).digest('hex');
      const previous = await db.prepare('SELECT checksum FROM schema_migrations WHERE version=$1').get(file);
      if (previous && previous.checksum !== hash) throw new Error('Migración aplicada modificada: ' + file);
      if (previous) continue;
      await db.exec(sql.replace(/\bpaysafe\b/g, db.schema));
      await db.prepare('INSERT INTO schema_migrations(version,checksum) VALUES ($1,$2)').run(file, hash);
    }
    await db.exec('REVOKE ALL ON "' + db.schema + '".schema_migrations FROM paysafe_api');
    await db.exec('GRANT SELECT ON "' + db.schema + '".schema_migrations TO paysafe_api');
    return { migrations: files.length };
  });
}
