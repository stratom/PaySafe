import { parseArgs } from 'node:util';
import { readFile } from 'node:fs/promises';
import { openDatabase } from '../src/platform/server/database.mjs';
import { migrate } from '../src/platform/server/migrations.mjs';
import { importSnapshot,populateBusinesses } from '../src/app/server/data.mjs';
const {values,positionals}=parseArgs({allowPositionals:true,options:{source:{type:'string'},'dry-run':{type:'boolean'},'owner-id':{type:'string'},'taqueria-id':{type:'string'}}});
const connectionString=process.env.MIGRATION_DATABASE_URL;
if(!connectionString)throw new Error('Configura MIGRATION_DATABASE_URL en .env. Nunca uses una clave en el navegador.');
const db=openDatabase(':memory:',{connectionString});
try {
 const action=positionals[0];
 let report;
 if(action==='migrate') report=await migrate(db);
 else {
  await db.ready();
  if(action==='import')report=await importSnapshot(db,{source:values.source,dryRun:values['dry-run']});
  else if(action==='populate')report=await populateBusinesses(db,{ownerId:values['owner-id'],taqueriaId:values['taqueria-id'],dataset:JSON.parse(await readFile(new URL('../data/initial-businesses.json',import.meta.url),'utf8'))});
  else if(action==='runtime-role') {
   const password=process.env.APP_DB_PASSWORD;
   if(!password||password.length<24)throw new Error('APP_DB_PASSWORD debe tener al menos 24 caracteres.');
   await db.transaction(async()=>{
    await db.lock('paysafe:runtime-role');
    if(!(await db.query("SELECT 1 FROM pg_roles WHERE rolname='paysafe_runtime'")).rows.length)await db.exec('CREATE ROLE paysafe_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT');
    const literal=(await db.query('SELECT quote_literal($1) AS value',[password])).rows[0].value;
    await db.exec('ALTER ROLE paysafe_runtime PASSWORD '+literal);
    await db.exec('GRANT paysafe_api TO paysafe_runtime');
   });
   report={role:'paysafe_runtime',ready:true};
  } else throw new Error('Acción desconocida.');
 }
 console.log(JSON.stringify(report,null,2));
} catch(error) {
 // Database errors can contain credential-bearing connection details or private rows.
 console.error(error.status?error.message:(error.code?'Falló la operación de datos ('+error.code+'). Revisa permisos, conectividad y migraciones.':error.message));
 process.exitCode=1;
} finally {await db.close();}
