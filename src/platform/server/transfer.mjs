const identifier = (value) => { if (!/^[a-z][a-z0-9_]*$/.test(value)) throw new Error('Identificador inválido.'); return '"' + value + '"'; };
const canonical = (value) => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((key) => [key,canonical(value[key])])) : value;
export function moduleTransfer(tables) {
  return {
    tables,
    async exportRows(db) {
      const records = {};
      for (const table of tables) records[table] = (await db.query('SELECT * FROM ' + identifier(table) + ' ORDER BY record_order')).rows;
      return records;
    },
    readSource(source) {
      return Object.fromEntries(tables.map((table) => [table,
        source.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)
        ? source.prepare('SELECT *,rowid AS record_order FROM '+identifier(table)+' ORDER BY rowid').all() : []]));
    },
    async inventory(db) {
      const entries=[];
      for (const table of tables) entries.push([table, Number((await db.query('SELECT count(*) AS count FROM '+identifier(table))).rows[0].count)]);
      return Object.fromEntries(entries);
    },
    async importRows(db, records) {
      const report={};
      for (const table of tables) {
        const rows=records[table]??[];
        const columns=(await db.query('SELECT column_name,data_type FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2 ORDER BY ordinal_position',[db.schema,table])).rows;
        if (!columns.length) throw new Error('Falta tabla: '+table);
        const names=new Set(columns.map(c=>c.column_name)), json=new Set(columns.filter(c=>c.data_type==='jsonb').map(c=>c.column_name));
        for (const row of rows) {
          const keys=Object.keys(row); if(keys.some(k=>!names.has(k)))throw new Error('Columnas incompatibles: '+table);
          const values=keys.map(k=>json.has(k)?JSON.stringify(typeof row[k]==='string'?JSON.parse(row[k]):row[k]):row[k]);
          await db.query('INSERT INTO '+identifier(table)+'('+keys.map(identifier).join(',')+') OVERRIDING SYSTEM VALUE VALUES ('+keys.map((_,i)=>'$'+(i+1)).join(',')+')',values);
        }
        if(rows.length)await db.query("SELECT setval(pg_get_serial_sequence($1,'record_order'),(SELECT max(record_order) FROM "+identifier(table)+'),true)',[db.schema+'.'+table]);
        const saved=(await db.query('SELECT * FROM '+identifier(table)+' ORDER BY record_order')).rows;
        const actual=saved.map(r=>Object.fromEntries(Object.keys(rows[0]??{}).map(k=>[k,json.has(k)?r[k]:typeof rows[0]?.[k]==='number'?Number(r[k]):r[k]])));
        const expected=rows.map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,json.has(k)&&typeof v==='string'?JSON.parse(v):v])));
        if(JSON.stringify(canonical(actual))!==JSON.stringify(canonical(expected)))throw new Error('Verificación fallida: '+table);
        report[table]={count:rows.length,verified:true};
      }
      return report;
    }
  };
}
