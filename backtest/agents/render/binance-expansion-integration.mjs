import pg from 'pg';import assert from 'node:assert/strict';import {runBinanceBatch,planArchives,PROTOCOL,EXPANSION_PROTOCOL} from './binance-library.mjs';
const db=new pg.Pool({connectionString:process.env.DATABASE_URL,max:2});
try{
 const old=await runBinanceBatch(db,{limit:2});assert.equal(old.verifiedArchives,2);
 const before=(await db.query("SELECT archive_key,zip_sha256,sequence_sha256,bars FROM cj_binance_um_receipts ORDER BY archive_key")).rows;
 const a=await runBinanceBatch(db,{protocol:EXPANSION_PROTOCOL,limit:2});assert.equal(a.verifiedArchives,2);assert.equal(a.verifiedBars,planArchives(EXPANSION_PROTOCOL).slice(0,2).reduce((n,x)=>n+x.bars,0));
 const b=await runBinanceBatch(db,{protocol:EXPANSION_PROTOCOL,limit:1});assert.equal(b.verifiedArchives,3);
 const after=(await db.query("SELECT r.archive_key,r.zip_sha256,r.sequence_sha256,r.bars FROM cj_binance_um_receipts r JOIN cj_binance_um_archive_queue q USING(archive_key) WHERE q.protocol=$1 ORDER BY archive_key",[PROTOCOL])).rows;assert.deepEqual(after,before);
 const total=await db.query('SELECT count(*)::int AS n FROM cj_binance_um_candles');assert.equal(total.rows[0].n,old.verifiedBars+b.verifiedBars);
 const queue=await db.query('SELECT protocol,count(*)::int AS n FROM cj_binance_um_archive_queue GROUP BY protocol');assert.equal(queue.rows.find(x=>x.protocol===PROTOCOL).n,1775);assert.equal(queue.rows.find(x=>x.protocol===EXPANSION_PROTOCOL).n,2075);
 console.log('CJ_BINANCE_EXPANSION_INTEGRATION PASS '+JSON.stringify({old:old.verifiedBars,expansion:b.verifiedBars}));
}finally{await db.end();}
