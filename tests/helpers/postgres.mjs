import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { openDatabase } from '../../src/platform/server/database.mjs';
import { migrate } from '../../src/platform/server/migrations.mjs';
export async function postgresFixture() {
  let engine,server;
  const external=process.env.TEST_DATABASE_URL;
  if(external&&!new URL(external).pathname.endsWith('_test'))throw new Error('TEST_DATABASE_URL debe apuntar a una base cuyo nombre termine en _test.');
  let connectionString=external;
  if(!external) {
    engine=await PGlite.create();
    server=new PGLiteSocketServer({db:engine,host:'127.0.0.1',port:0,maxConnections:30});
    await server.start();
    connectionString='postgresql://postgres:postgres@'+server.getServerConn()+'/postgres';
  }
  const schema='test_'+randomUUID().replaceAll('-','');
  const poolMax=external?5:1;
  const db=openDatabase(':memory:',{connectionString,schema,poolMax});
  await migrate(db);
  return {db,connectionString,schema,poolMax,embedded:!external,async close(){
    try { await db.exec('ROLLBACK'); await db.exec('DROP SCHEMA "'+schema+'" CASCADE'); }
    finally { await db.close(); if(server)await server.stop();if(engine)await engine.close(); }
  }};
}
