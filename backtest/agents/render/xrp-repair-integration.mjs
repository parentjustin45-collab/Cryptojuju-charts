import assert from 'node:assert/strict';import pg from 'pg';
import {initBinance,planArchives,PROTOCOL,EXPANSION_PROTOCOL} from './binance-library.mjs';
import {runXrpRepair} from './binance-xrp-repair.mjs';
import {XRP_KEYS,xrpProof,repairScope,requireXrpProof} from './binance-xrp-repair-scope.mjs';
import {replayCanonicalBinanceReceipt} from './binance-composite-integration.mjs';
const db=new pg.Pool({connectionString:process.env.CJ_TEST_POSTGRES_URL,max:2});
const env={CJ_XRP_COMPOSITE_REPAIR_ENABLED:'1',CJ_BINANCE_GAP_MERGE_ENABLED:'1',CJ_BINANCE_COMPOSITE_INTEGRATION_ENABLED:'1'};
try{
 await initBinance(db,PROTOCOL);await initBinance(db,EXPANSION_PROTOCOL);
 const jobs=planArchives(EXPANSION_PROTOCOL).filter(j=>XRP_KEYS.includes(j.key));assert.equal(jobs.length,10);
 for(const j of jobs){assert.ok(xrpProof(j));assert.equal(repairScope(j,PROTOCOL),false);assert.throws(()=>xrpProof({...j,bars:1}),/XRP_TARGET_SCOPE/);assert.throws(()=>requireXrpProof(j,[],{rows:[],recoveredBars:0}),/XRP_APPROVED_PROOF_CHANGED/);}
 await db.query("UPDATE cj_binance_um_archive_queue SET status='RETRY',attempts=1,lease_until=now()-interval '1 hour',error='ARCHIVE_TARGET_GAP' WHERE archive_key=ANY($1::text[])",[XRP_KEYS]);
 const untouched=async()=>(await db.query("SELECT archive_key,status,attempts,protocol FROM cj_binance_um_archive_queue WHERE NOT(archive_key=ANY($1::text[])) ORDER BY archive_key",[XRP_KEYS])).rows;
 const before=await untouched();assert.equal(before.length,3840);
 const snapDaily=async()=>({receipts:(await db.query("SELECT archive_key,zip_sha256,sequence_sha256,bars,receipt_kind FROM cj_binance_um_receipts WHERE archive_key LIKE '%XRPUSDT-1d-%' ORDER BY archive_key")).rows,candles:(await db.query("SELECT open_ms,candle_sha256 FROM cj_binance_um_candles WHERE symbol='XRPUSDT' AND timeframe='1d' ORDER BY open_ms")).rows});
 let dailyBefore=null,priorBefore=null,priorSix=null,priorEight=null;
 const snapEight=async()=>({receipts:(await db.query("SELECT archive_key,zip_sha256,sequence_sha256,bars,receipt_kind FROM cj_binance_um_receipts WHERE archive_key LIKE '%XRPUSDT-1d-%' OR archive_key LIKE '%XRPUSDT-4h-%' OR archive_key LIKE '%XRPUSDT-1h-%' OR archive_key LIKE '%XRPUSDT-30m-%' ORDER BY archive_key")).rows,candles:(await db.query("SELECT timeframe,open_ms,candle_sha256 FROM cj_binance_um_candles WHERE symbol='XRPUSDT' AND timeframe IN ('1d','4h','1h','30m') ORDER BY timeframe,open_ms")).rows});
 const snapSix=async()=>({receipts:(await db.query("SELECT archive_key,zip_sha256,sequence_sha256,bars,receipt_kind FROM cj_binance_um_receipts WHERE archive_key LIKE '%XRPUSDT-1d-%' OR archive_key LIKE '%XRPUSDT-4h-%' OR archive_key LIKE '%XRPUSDT-1h-%' ORDER BY archive_key")).rows,candles:(await db.query("SELECT timeframe,open_ms,candle_sha256 FROM cj_binance_um_candles WHERE symbol='XRPUSDT' AND timeframe IN ('1d','4h','1h') ORDER BY timeframe,open_ms")).rows});
 const snapPrior=async()=>({receipts:(await db.query("SELECT archive_key,zip_sha256,sequence_sha256,bars,receipt_kind FROM cj_binance_um_receipts WHERE archive_key LIKE '%XRPUSDT-1d-%' OR archive_key LIKE '%XRPUSDT-4h-%' ORDER BY archive_key")).rows,candles:(await db.query("SELECT timeframe,open_ms,candle_sha256 FROM cj_binance_um_candles WHERE symbol='XRPUSDT' AND timeframe IN ('1d','4h') ORDER BY timeframe,open_ms")).rows});
 for(const j of jobs){if(j.timeframe==='4h'&&!dailyBefore)dailyBefore=await snapDaily();if(j.timeframe==='1h'&&!priorBefore)priorBefore=await snapPrior();if(j.timeframe==='30m'&&!priorSix)priorSix=await snapSix();if(j.timeframe==='15m'&&!priorEight)priorEight=await snapEight();const r=await runXrpRepair(db,{env});console.log('CJ_XRP_REPAIR_STAGE '+JSON.stringify(r.staged));assert.equal(r.staged.status,'COMPOSITE_VERIFIED_STAGED');assert.equal(r.canonical.status,'BINANCE_COMPOSITE_CANONICAL_VERIFIED');assert.equal(r.canonical.readerReplayVerified,true);assert.equal(r.canonical.sequenceSha256,xrpProof(j).sequence);assert.equal(r.canonical.insertedBars,j.bars);console.log('CJ_XRP_REPAIR_PG '+JSON.stringify(r.canonical));}
 assert.deepEqual(await untouched(),before);assert.equal(dailyBefore.candles.length,58);assert.deepEqual(await snapDaily(),dailyBefore);assert.equal(priorBefore.candles.length,406);assert.deepEqual(await snapPrior(),priorBefore);assert.equal(priorSix.candles.length,1798);assert.deepEqual(await snapSix(),priorSix);assert.equal(priorEight.candles.length,4582);assert.deepEqual(await snapEight(),priorEight);
 const q=await db.query("SELECT archive_key,status,attempts FROM cj_binance_um_archive_queue WHERE archive_key=ANY($1::text[]) ORDER BY archive_key",[XRP_KEYS]);assert.ok(q.rows.every(r=>r.status==='VERIFIED'&&r.attempts===1));
 for(const j of jobs){const r=await db.query("SELECT trim(zip_sha256) AS digest,trim(sequence_sha256) AS seq,zip_bytes,bars,receipt_kind FROM cj_binance_um_receipts WHERE archive_key=$1",[j.key]);assert.equal(r.rowCount,1);assert.equal((await replayCanonicalBinanceReceipt(db,j,r.rows[0])).rows.length,j.bars);}
 assert.equal((await db.query('SELECT count(*)::int AS n FROM cj_binance_um_candles')).rows[0].n,10150);
 assert.equal((await runXrpRepair(db,{env})).status,'XRP_REPAIR_COMPLETE');
 assert.equal((await db.query('SELECT count(*)::int AS n FROM cj_binance_um_candles')).rows[0].n,10150);
 console.log('CJ_XRP_REPAIR_PG PASS 10150 rows, 3840 unrelated jobs unchanged, idempotent replay');
}finally{await db.end();}
