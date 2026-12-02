import {parseArgs} from 'node:util';
import {randomBytes} from 'node:crypto';
import {readFile,writeFile,mkdir,access} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {PGlite} from '@electric-sql/pglite';
import {PGLiteSocketServer} from '@electric-sql/pglite-socket';
import {openDatabase} from '../src/platform/server/database.mjs';
import {migrate} from '../src/platform/server/migrations.mjs';
import {importSnapshot,populateBusinesses,exportBusinessRows} from '../src/app/server/data.mjs';
import {buildDirectExport} from '../src/app/server/direct-export.mjs';
const {values}=parseArgs({options:{source:{type:'string',default:'.data/paysafe.sqlite'},'owner-id':{type:'string'},'taqueria-id':{type:'string'},output:{type:'string',default:'.data/supabase-carga-completa.sql'}}});
const output=resolve(values.output),envFile=output.replace(/\.sql$/i,'')+'.env';
if(!output.toLowerCase().endsWith('.sql'))throw new Error('El destino debe terminar en .sql.');
for(const file of [output,envFile]) {
  const exists=await access(file).then(()=>true,()=>false);
  if(exists)throw new Error('El archivo de salida ya existe. Usa otro --output para conservarlo.');
}
let engine,socket,stage,target;
try {
  engine=await PGlite.create();
  socket=new PGLiteSocketServer({db:engine,host:'127.0.0.1',port:0,maxConnections:20});
  await socket.start();
  const connectionString='postgresql://postgres:postgres@'+socket.getServerConn()+'/postgres';
  stage=openDatabase(':memory:',{connectionString,schema:'export_stage',poolMax:1});
  await migrate(stage);
  const imported=await importSnapshot(stage,{source:values.source});
  const ownerId=values['owner-id']??(imported.owners.length===1?imported.owners[0].id:null);
  if(!ownerId)throw new Error('Indica --owner-id; no hay un único propietario.');
  const dataset=JSON.parse(await readFile(new URL('../data/initial-businesses.json',import.meta.url),'utf8'));
  const populated=await populateBusinesses(stage,{ownerId,taqueriaId:values['taqueria-id'],dataset});
  const runtimePassword=randomBytes(32).toString('hex');
  const generated=await buildDirectExport(stage,{runtimePassword});
  // The exact resulting SQL is executed, repeated and checked in an isolated target.
  await stage.exec(generated.sql);
  target=openDatabase(':memory:',{connectionString,poolMax:1});
  await target.ready();
  const restored=await exportBusinessRows(target);
  const original={...generated.records};delete original.schema_migrations;
  if(JSON.stringify(restored)!==JSON.stringify(original))throw new Error('La verificación del SQL difiere del origen.');
  await stage.exec(generated.sql);
  if(JSON.stringify(await exportBusinessRows(target))!==JSON.stringify(restored))throw new Error('La repetición alteró datos.');
  await migrate(target);
  let env=await readFile(new URL('../.env.example',import.meta.url),'utf8');
  env='# PRIVADO. Sustituye PROJECT_REF y HOST_POOLER por los de Connect > Session pooler.\n# Corresponde exclusivamente al SQL generado junto a este archivo.\n'+env
    .replace(/^DATABASE_URL=.*$/m,'DATABASE_URL=postgresql://paysafe_runtime.PROJECT_REF:'+runtimePassword+'@HOST_POOLER:5432/postgres')
    .replace(/^APP_DB_PASSWORD=.*$/m,'APP_DB_PASSWORD='+runtimePassword);
  await mkdir(dirname(output),{recursive:true});
  await writeFile(output,generated.sql,{flag:'wx',mode:0o600});
  await writeFile(envFile,env,{flag:'wx',mode:0o600});
  console.log(JSON.stringify({sql:output,connectionTemplate:envFile,backup:imported.backup,ownerId,businesses:populated.businesses.map(({name})=>name),counts:generated.counts,verified:{restored:true,repeatedWithoutChanges:true,migrationHistoryCompatible:true},uploaded:false},null,2));
} catch(error) {
  console.error('No se completó la exportación SQL. Código: '+(error.code??error.status??'EXPORT_FAILURE'));
  process.exitCode=1;
} finally {
  if(target)await target.close();
  if(stage)await stage.close();
  if(socket)await socket.stop();
  if(engine)await engine.close();
}
