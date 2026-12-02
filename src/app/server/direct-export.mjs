import { readFile,readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { exportBusinessRows } from './data.mjs';
import { renderDirectSql } from '../../platform/server/sql-export.mjs';
export async function buildDirectExport(db,{runtimePassword}={}) {
  const directory=fileURLToPath(new URL('../../../supabase/migrations/',import.meta.url));
  const history=(await db.query('SELECT * FROM schema_migrations ORDER BY version')).rows;
  const files=(await readdir(directory)).filter(name=>/^\d+_[a-z0-9_]+\.sql$/.test(name)).sort();
  if(files.length!==history.length)throw new Error('El historial no coincide con las migraciones.');
  const migrations=[];
  for(const version of files) {
    const sql=await readFile(directory+'/'+version,'utf8');
    const checksum=createHash('sha256').update(sql).digest('hex');
    if(history.find(row=>row.version===version)?.checksum!==checksum)throw new Error('Checksum de migración incompatible.');
    migrations.push({version,sql,checksum});
  }
  const records={schema_migrations:history,...await exportBusinessRows(db)};
  return {...renderDirectSql({records,migrations,runtimePassword}),records};
}
