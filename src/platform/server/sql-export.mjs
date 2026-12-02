import { createHash } from 'node:crypto';
const quoteIdentifier = value => {
  if (!/^[a-z][a-z0-9_]*$/.test(value)) throw new Error('Identificador SQL inválido.');
  return '"' + value + '"';
};
export function sqlLiteral(value) {
  if (value === null) return 'NULL';
  if (value instanceof Date) return sqlLiteral(value.toISOString());
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Número SQL inválido.');
    return String(value);
  }
  if (typeof value === 'bigint') return String(value);
  if (typeof value === 'object') return sqlLiteral(JSON.stringify(value)) + '::jsonb';
  if (typeof value !== 'string' || value.includes('\0')) throw new Error('Valor SQL incompatible.');
  return "E'" + value.replaceAll('\\','\\\\').replaceAll("'","''") + "'";
}
export function renderDirectSql({ records, migrations, runtimePassword }) {
  if (!/^[a-f0-9]{64}$/.test(runtimePassword)) throw new Error('La contraseña de ejecución debe ser aleatoria de 32 bytes.');
  const counts = Object.fromEntries(Object.entries(records).map(([table,rows]) => [table,rows.length]));
  const runtimeCredentialHash = createHash('sha256').update(runtimePassword).digest('hex');
  const loadId = createHash('sha256').update(JSON.stringify({ records, migrations, runtimeCredentialHash })).digest('hex');
  let payload = migrations.map(m => m.sql).join('\n');
  payload += '\nCREATE TABLE paysafe.schema_migrations(version TEXT PRIMARY KEY,checksum TEXT NOT NULL,applied_at TIMESTAMPTZ NOT NULL DEFAULT now());\n';
  for (const [table, rows] of Object.entries(records)) {
    for (const row of rows) {
      const columns = Object.keys(row);
      payload += 'INSERT INTO paysafe.' + quoteIdentifier(table) + '(' + columns.map(quoteIdentifier).join(',') + ')'
        + (columns.includes('record_order') ? ' OVERRIDING SYSTEM VALUE' : '') + ' VALUES ('
        + columns.map(key => sqlLiteral(row[key])).join(',') + ');\n';
    }
    if (rows[0] && 'record_order' in rows[0]) payload += "SELECT setval(pg_get_serial_sequence(" + sqlLiteral('paysafe.'+table) + ",'record_order'),(SELECT max(record_order) FROM paysafe." + quoteIdentifier(table) + '),true);\n';
  }
  payload += "REVOKE ALL ON paysafe.schema_migrations FROM paysafe_api;\nGRANT SELECT ON paysafe.schema_migrations TO paysafe_api;\n";
  payload += "CREATE ROLE paysafe_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS INHERIT PASSWORD " + sqlLiteral(runtimePassword) + ";\nGRANT paysafe_api TO paysafe_runtime;\n";
  for (const [table, count] of Object.entries(counts)) payload += 'DO $verify$ BEGIN IF (SELECT count(*) FROM paysafe.' + quoteIdentifier(table) + ') <> ' + count + " THEN RAISE EXCEPTION 'Conteo incorrecto en " + table + "'; END IF; END $verify$;\n";
  payload += "CREATE TABLE paysafe.direct_loads(load_id TEXT PRIMARY KEY,loaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),report JSONB NOT NULL);\n";
  payload += 'INSERT INTO paysafe.direct_loads(load_id,report) VALUES (' + sqlLiteral(loadId) + ',' + sqlLiteral({ counts }) + ');\n';
  payload += "REVOKE ALL ON paysafe.direct_loads FROM PUBLIC,paysafe_api;\n";
  const body = [
    'BEGIN',
    "PERFORM pg_advisory_xact_lock(hashtextextended('paysafe:direct-load',0));",
    "IF to_regclass('paysafe.direct_loads') IS NOT NULL THEN",
    " IF EXISTS (SELECT 1 FROM paysafe.direct_loads WHERE load_id="+sqlLiteral(loadId)+") THEN",
    "  RAISE NOTICE 'Esta carga ya fue aplicada. No se modificaron los registros.'; RETURN;",
    " END IF;",
    " RAISE EXCEPTION 'Existe otra carga de PaySafe. No se sobrescribieron datos.';",
    "END IF;",
    "IF EXISTS (SELECT FROM pg_namespace WHERE nspname='paysafe') THEN",
    " RAISE EXCEPTION 'El esquema paysafe ya existe. Usa un proyecto nuevo sin tablas PaySafe.';",
    "END IF;",
    "IF EXISTS (SELECT FROM pg_roles WHERE rolname='paysafe_runtime') THEN",
    " RAISE EXCEPTION 'El usuario paysafe_runtime ya existe. Revisa el proyecto antes de cargar.';",
    "END IF;",
    'EXECUTE '+sqlLiteral(payload)+';',
    'END'
  ].join('\n');
  let delimiter = '$paysafe_' + loadId.slice(0,24) + '$';
  while (body.includes(delimiter)) delimiter = delimiter.slice(0,-1) + 'x$';
  const sql = '-- PRIVADO: contiene cuentas, hashes de contraseña y una credencial de ejecución.\n'
    + '-- Ejecutar TODO en SQL Editor como postgres, en el proyecto nuevo de Supabase.\n'
    + '-- Una repetición del mismo archivo conserva los cambios posteriores.\n'
    + 'BEGIN;\nDO ' + delimiter + '\n' + body + '\n' + delimiter + ';\nCOMMIT;\n'
    + 'SELECT report AS resultado FROM paysafe.direct_loads WHERE load_id=' + sqlLiteral(loadId) + ';\n';
  return { sql, loadId, counts };
}
