import { DatabaseSync, backup } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { identityService, transfer as identityTransfer } from '../../features/identity-access/server/index.mjs';
import { merchantService, transfer as merchantTransfer } from '../../features/merchant/server/index.mjs';
import { paymentsService, transfer as paymentTransfer } from '../../features/payments/server/index.mjs';
import { sharingService, transfer as sharingTransfer } from '../../features/whatsapp/server/index.mjs';
import { transfer as guardianTransfer } from '../../features/fraud-shield/server/index.mjs';
import { schedulingService, transfer as calendarTransfer } from '../../features/scheduling/server/index.mjs';
import { transfer as ordersTransfer } from '../../features/orders/server/index.mjs';
import { transaction } from '../../platform/server/database.mjs';
import { addDateDays, localDateTime } from '../../platform/time.ts';
import { createCapabilities } from './capabilities.mjs';
const transfers=[identityTransfer,merchantTransfer,paymentTransfer,sharingTransfer,guardianTransfer,calendarTransfer,ordersTransfer];
export async function exportBusinessRows(db) {
  const records={};
  for (const transfer of transfers) Object.assign(records,await transfer.exportRows(db));
  for (const table of ['data_imports','data_batches']) records[table]=(await db.query('SELECT * FROM '+table+' ORDER BY 1')).rows;
  return records;
}
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
function validateSnapshot(records) {
  const users=new Set(records.access_users.map(r=>r.id)), merchants=new Set(records.merchant_profiles.map(r=>r.id));
  const charges=new Map(records.payment_charges.map(r=>[r.id,r]));
  const resources=new Map(records.calendar_resources.map(r=>[r.id,r]));
  const events=new Set(records.calendar_appointments.map(r=>r.id));
  for(const row of records.access_memberships)if(!users.has(row.user_id)||!merchants.has(row.merchant_id))throw new Error('Membresía huérfana.');
  for(const id of merchants)if(!records.access_memberships.some(r=>r.merchant_id===id&&r.role==='owner'))throw new Error('Comercio sin propietario: '+id);
  for(const [table,rows] of Object.entries(records))for(const row of rows) {
    if(row.merchant_id&&!merchants.has(row.merchant_id))throw new Error('Comercio huérfano en '+table);
    for(const field of ['buyer_id','buyer_user_id','user_id'])if(row[field]&&!users.has(row[field]))throw new Error('Usuario huérfano en '+table);
    for(const field of ['data','settings'])if(typeof row[field]==='string') {
      const value=JSON.parse(row[field]);
      if(value.id&&row.id&&value.id!==row.id)throw new Error('ID inconsistente: '+table);
      if(value.merchantId&&row.merchant_id&&value.merchantId!==row.merchant_id)throw new Error('Comercio inconsistente: '+table);
    }
  }
  for(const row of [...records.payment_movements,...records.whatsapp_shares])if(charges.get(row.charge_id)?.merchant_id!==row.merchant_id)throw new Error('Cobro huérfano o de otro comercio.');
  for(const row of records.calendar_appointments) {
    if(resources.get(row.resource_id)?.merchant_id!==row.merchant_id)throw new Error('Recurso de calendario inconsistente.');
    const event=JSON.parse(row.data);
    if(event.chargeId&&charges.get(event.chargeId)?.merchant_id!==row.merchant_id)throw new Error('Vínculo de cita inconsistente.');
  }
  for(const row of records.calendar_history)if(!events.has(row.appointment_id))throw new Error('Historial de cita huérfano.');
  for(const row of records.access_users)if(!/^[a-f0-9]{32}$/.test(row.salt)||!/^[a-f0-9]{128}$/.test(row.password_hash))throw new Error('Credencial incompatible.');
}
export async function importSnapshot(db,{source,dryRun=false,backupDirectory=resolve('.data/backups')}={}) {
  if(db.dialect!=='postgres')throw new Error('La importación requiere PostgreSQL.');
  if(!source)throw new Error('Indica --source con el archivo SQLite.');
  const filename=resolve(source);
  await mkdir(backupDirectory,{recursive:true});
  const original=new DatabaseSync(filename,{readOnly:true});
  const snapshot=resolve(backupDirectory,'paysafe-before-import-'+Date.now()+'-'+randomUUID()+'.sqlite');
  try {await backup(original,snapshot);}finally{original.close();}
  const sqlite=new DatabaseSync(snapshot,{readOnly:true});
  let records;
  try {
    if(sqlite.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||sqlite.prepare('PRAGMA foreign_key_check').all().length)throw new Error('SQLite no supera integridad.');
    records=Object.assign({},...transfers.map(t=>t.readSource(sqlite)));
  }finally{sqlite.close();}
  validateSnapshot(records);
  const sourceHash=hash(records);
  const summary={sourceHash,backup:snapshot,counts:Object.fromEntries(Object.entries(records).map(([k,v])=>[k,v.length])),owners:records.access_users.filter(u=>records.access_memberships.some(m=>m.user_id===u.id&&m.role==='owner')).map(({id,name})=>({id,name}))};
  const existing=await db.prepare('SELECT report FROM data_imports WHERE source_hash=$1').get(sourceHash);
  if(existing)return {...summary,alreadyImported:true};
  for(const t of transfers)if(Object.values(await t.inventory(db)).some(n=>n!==0))throw new Error('El destino contiene registros. Usa un proyecto vacío; no se sobrescribió nada.');
  if(dryRun)return {...summary,dryRun:true};
  return transaction(db,async()=>{
    await db.lock('paysafe:data-import');
    if(await db.prepare('SELECT source_hash FROM data_imports WHERE source_hash=$1').get(sourceHash))return {...summary,alreadyImported:true};
    for(const t of transfers)if(Object.values(await t.inventory(db)).some(n=>n!==0))throw new Error('El destino contiene registros. Usa un proyecto vacío; no se sobrescribió nada.');
    const verified={};
    for(const t of transfers)Object.assign(verified,await t.importRows(db,records));
    const report={...summary,verified};
    await db.prepare('INSERT INTO data_imports(source_hash,report) VALUES ($1,$2)').run(sourceHash,JSON.stringify(report));
    return report;
  });
}
export async function populateBusinesses(db,{ownerId,taqueriaId,dataset,now=Date.now()}={}) {
  if(db.dialect!=='postgres')throw new Error('La carga requiere PostgreSQL.');
  if(!dataset || dataset.version!=='comercios-v1' || !Array.isArray(dataset.businesses) || dataset.businesses.length!==5)throw new Error('Carga inicial incompatible.');
  if(new Set(dataset.businesses.map(b=>b.key)).size!==5 || new Set(dataset.businesses.map(b=>b.name)).size!==5 || dataset.businesses.some(b=>typeof b.key!=='string'||typeof b.name!=='string'||typeof b.type!=='string'||typeof b.concept!=='string'||!Array.isArray(b.amounts)||b.amounts.length!==5||b.amounts.some(a=>typeof a!=='number'||a<=0||!Number.isSafeInteger(a*100))))throw new Error('Revisa los nombres, claves e importes de la carga inicial.');
  if(!ownerId)throw new Error('Indica --owner-id con tu ID de cuenta importada.');
  const identity=await identityService(db), merchants=await merchantService(db), payments=await paymentsService(db);
  const sharing=await sharingService(db), calendar=await schedulingService(db);
  const user=await identity.userById(ownerId);
  const capabilities=await createCapabilities({db,identity,merchants,payments,sharing,origin:'http://localhost',initialize:false});
  const batchKey='comercios-v1:'+ownerId;
  return transaction(db,async()=>{
    await db.lock('paysafe:populate:'+ownerId);
    const previous=await db.prepare('SELECT report FROM data_batches WHERE batch_key=$1').get(batchKey);
    if(previous)return {...JSON.parse(previous.report),alreadyPopulated:true};
    const owned=(await identity.memberships(ownerId)).filter(m=>m.role==='owner');
    const options=await Promise.all(owned.map(async m=>({id:m.merchantId,settings:await merchants.get(m.merchantId)})));
    const result=[];
    const channels=['counter','whatsapp','business-qr','counter','whatsapp'];
    for(const definition of dataset.businesses) {
      const matches=options.filter(m=>m.settings.name===definition.name);
      let match=definition.key==='taqueria'&&taqueriaId?options.find(m=>m.id===taqueriaId):matches[0];
      if(definition.key==='taqueria'&&taqueriaId&&!match)throw new Error('La taquería indicada no pertenece al propietario.');
      if(matches.length>1&&!(definition.key==='taqueria'&&taqueriaId))throw new Error('Nombre duplicado: '+definition.name+'. Selecciona un comercio inequívoco.');
      const reused=!!match;
      if(!match) {
        const id=await merchants.create(user,{name:definition.name});
        await identity.addOwner(ownerId,id);
        await merchants.save(id,{...await merchants.get(id),businessType:definition.type});
        match={id,settings:await merchants.get(id)};
      }
      await calendar.ensurePrimary(match.id);
      const charges=[];
      for(let i=0;i<5;i++)charges.push(await capabilities.createCharge(match.id,{customer:'Cliente de mostrador '+(i+1),concept:definition.concept,phone:'',amountCents:definition.amounts[i]*100,channel:channels[i],expiresInMinutes:1440},ownerId,null));
      const resource=(await calendar.resources(match.id))[0];
      const appointments=[];
      const today=localDateTime(now,match.settings.timeZone).slice(0,10);
      for(let i=1;i<=2;i++)appointments.push(...await calendar.create(match.id,{resourceId:resource.id,title:i===1?'Atención comercial':'Revisión de solicitud',customer:'Cliente de mostrador '+i,startLocal:addDateDays(today,i)+'T'+(i===1?'12:00':'13:00'),durationMinutes:30,status:'pending',kind:'appointment',notes:'',repeatCount:1},match.settings.timeZone));
      result.push({key:definition.key,merchantId:match.id,name:match.settings.name,reused,charges:charges.map(c=>c.id),appointments:appointments.map(a=>a.id)});
    }
    const report={batch:batchKey,ownerId,businesses:result,createdAt:new Date(now).toISOString()};
    await db.prepare('INSERT INTO data_batches(batch_key,owner_id,report) VALUES ($1,$2,$3)').run(batchKey,ownerId,JSON.stringify(report));
    return report;
  });
}
