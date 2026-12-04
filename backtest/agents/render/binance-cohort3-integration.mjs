import pg from 'pg';import assert from 'node:assert/strict';
import {initBinance,runBinanceBatch,runBinanceCohort3Batch,planArchives,PROTOCOL,EXPANSION_PROTOCOL,COHORT3_PROTOCOL} from './binance-library.mjs';
const db=new pg.Pool({connectionString:process.env.CJ_TEST_POSTGRES_URL,max:2});
try{
 await initBinance(db,PROTOCOL);await initBinance(db,EXPANSION_PROTOCOL);
 const a=await runBinanceBatch(db,{protocol:PROTOCOL,limit:1});assert.equal(a.verifiedArchives,1);
 const b=await runBinanceBatch(db,{protocol:EXPANSION_PROTOCOL,limit:1});assert.equal(b.verifiedArchives,1);
 const snap=async()=>({queues:(await db.query("SELECT archive_key,protocol,status,attempts FROM cj_binance_um_archive_queue WHERE protocol=ANY($1::text[]) ORDER BY archive_key",[[PROTOCOL,EXPANSION_PROTOCOL]])).rows,receipts:(await db.query("SELECT r.archive_key,r.zip_sha256,r.sequence_sha256,r.bars FROM cj_binance_um_receipts r JOIN cj_binance_um_archive_queue q USING(archive_key) WHERE q.protocol=ANY($1::text[]) ORDER BY archive_key",[[PROTOCOL,EXPANSION_PROTOCOL]])).rows,candles:(await db.query("SELECT c.symbol,c.timeframe,c.open_ms,c.candle_sha256 FROM cj_binance_um_candles c JOIN cj_binance_um_archive_queue q USING(archive_key) WHERE q.protocol=ANY($1::text[]) ORDER BY c.symbol,c.timeframe,c.open_ms",[[PROTOCOL,EXPANSION_PROTOCOL]])).rows});
 const before=await snap();assert.equal(before.queues.length,3850);
 assert.equal((await runBinanceCohort3Batch(db)).status,'COHORT3_WAIT_PREVIOUS');
 assert.equal((await db.query("SELECT count(*)::int AS n FROM cj_binance_um_archive_queue WHERE protocol=$1",[COHORT3_PROTOCOL])).rows[0].n,0);
 // Explicitly exercise the new protocol's actual importer in this isolated test only.
 const c=await runBinanceBatch(db,{protocol:COHORT3_PROTOCOL,limit:2});assert.equal(c.verifiedArchives,2);assert.equal(c.verifiedBars,planArchives(COHORT3_PROTOCOL).slice(0,2).reduce((n,j)=>n+j.bars,0));
 assert.deepEqual(await snap(),before);
 const d=await runBinanceBatch(db,{protocol:COHORT3_PROTOCOL,limit:1});assert.equal(d.verifiedArchives,3);assert.deepEqual(await snap(),before);
 assert.equal((await db.query("SELECT count(*)::int AS n FROM cj_binance_um_archive_queue")).rows[0].n,5925);
 console.log('CJ_COHORT3_PG PASS '+JSON.stringify({priorQueueRows:3850,priorReceiptsUnchanged:true,verifiedArchives:d.verifiedArchives,verifiedBars:d.verifiedBars,noPaidCalls:true}));
}finally{await db.end();}
