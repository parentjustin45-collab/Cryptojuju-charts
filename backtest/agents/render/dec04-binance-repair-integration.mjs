import assert from 'node:assert/strict';import pg from 'pg';
import {initBinance,planArchives,PROTOCOL,EXPANSION_PROTOCOL,COHORT3_PROTOCOL,runBinanceBatch} from './binance-library.mjs';
import {runDec04Repair} from './dec04-binance-repair.mjs';
import {DEC04_KEYS,LTC_4H_KEYS,dec04ArchiveProof,repairScope,requireRepairProof} from './binance-xrp-repair-scope.mjs';
import {replayCanonicalBinanceReceipt} from './binance-composite-integration.mjs';
const db=new pg.Pool({connectionString:process.env.CJ_TEST_POSTGRES_URL,max:2});
const env={CJ_BINANCE_EXPANSION_ENABLED:'1',CJ_BINANCE_GAP_MERGE_ENABLED:'1',CJ_BINANCE_COMPOSITE_INTEGRATION_ENABLED:'1'};
try{
 await initBinance(db,PROTOCOL);await initBinance(db,EXPANSION_PROTOCOL);await initBinance(db,COHORT3_PROTOCOL);
 const jobs=planArchives(COHORT3_PROTOCOL).filter(j=>DEC04_KEYS.includes(j.key));assert.equal(jobs.length,6);assert.equal(jobs.reduce((s,j)=>s+j.bars,0),464);assert.equal(LTC_4H_KEYS.length,2);assert.equal(jobs.filter(j=>LTC_4H_KEYS.includes(j.key)).reduce((s,j)=>s+j.bars,0),348);
 for(const j of jobs){assert.ok(dec04ArchiveProof(j));assert.equal(repairScope(j,PROTOCOL),false);assert.equal(repairScope(j,EXPANSION_PROTOCOL),false);assert.throws(()=>dec04ArchiveProof({...j,bars:1}),/DEC04_TARGET_SCOPE/);assert.throws(()=>requireRepairProof(j,[],{rows:[],recoveredBars:0}),/DEC04_APPROVED_PROOF_CHANGED/);}
 // Preserve existing native receipts as well as earlier composite receipts from the preceding XRP integration test.
 const snap=async(exclude=DEC04_KEYS)=>({queues:(await db.query("SELECT archive_key,protocol,status,attempts FROM cj_binance_um_archive_queue WHERE NOT(archive_key=ANY($1::text[])) ORDER BY archive_key",[exclude])).rows,receipts:(await db.query("SELECT archive_key,zip_sha256,sequence_sha256,bars,receipt_kind FROM cj_binance_um_receipts WHERE NOT(archive_key=ANY($1::text[])) ORDER BY archive_key",[exclude])).rows,candles:(await db.query("SELECT symbol,timeframe,open_ms,candle_sha256 FROM cj_binance_um_candles WHERE NOT(archive_key=ANY($1::text[])) ORDER BY symbol,timeframe,open_ms",[exclude])).rows});
 // init receipt_kind even in API gate running this test by itself.
 const {initCompositeIntegration}=await import('./binance-composite-integration.mjs');
 await db.query("CREATE TABLE IF NOT EXISTS cj_binance_gap_composites (id char(64) PRIMARY KEY,archive_key text UNIQUE NOT NULL,status text NOT NULL,report text,report_sha256 char(64),created_at timestamptz NOT NULL DEFAULT now())");
 await initCompositeIntegration(db);
 await runBinanceBatch(db,{protocol:PROTOCOL,limit:1});
 const before=await snap();assert.equal(before.queues.length,5919);
 const q=await db.query("UPDATE cj_binance_um_archive_queue SET status='RETRY',attempts=2,lease_until=now()+interval '1 hour',error='ARCHIVE_TARGET_GAP' WHERE archive_key=ANY($1::text[]) RETURNING archive_key",[DEC04_KEYS]);assert.equal(q.rowCount,6);
 let priorDaily=null;for(const j of jobs){if(j.timeframe==='4h'&&!priorDaily)priorDaily=await snap(LTC_4H_KEYS);const r=await runDec04Repair(db,{env});assert.equal(r.staged.status,'COMPOSITE_VERIFIED_STAGED');assert.equal(r.canonical.status,'BINANCE_COMPOSITE_CANONICAL_VERIFIED');assert.equal(r.canonical.archiveKey,j.key);assert.equal(r.canonical.readerReplayVerified,true);assert.equal(r.canonical.sequenceSha256,dec04ArchiveProof(j).sequence);assert.equal(r.canonical.insertedBars,j.bars);console.log('CJ_DEC04_PG '+JSON.stringify(r.canonical));}
 assert.deepEqual(await snap(),before);
 const done=await db.query("SELECT status,attempts FROM cj_binance_um_archive_queue WHERE archive_key=ANY($1::text[])",[DEC04_KEYS]);assert.equal(done.rowCount,6);assert.ok(done.rows.every(r=>r.status==='VERIFIED'&&r.attempts===2));
 for(const j of jobs){const r=await db.query("SELECT trim(zip_sha256) AS digest,trim(sequence_sha256) AS seq,zip_bytes,bars,receipt_kind FROM cj_binance_um_receipts WHERE archive_key=$1",[j.key]);assert.equal((await replayCanonicalBinanceReceipt(db,j,r.rows[0])).rows.length,j.bars);}
 assert.equal((await runDec04Repair(db,{env})).status,'DEC04_REPAIR_COMPLETE');assert.ok(priorDaily);assert.deepEqual(await snap(LTC_4H_KEYS),priorDaily);
 assert.deepEqual(await snap(),before);
 assert.equal((await db.query("SELECT count(*)::int AS n FROM cj_binance_um_candles WHERE archive_key=ANY($1::text[])",[DEC04_KEYS])).rows[0].n,464);
 console.log('CJ_DEC04_LTC_4H_PG PASS 348 new canonical bars; 116 prior daily rows preserved; 5923 unrelated queue rows unchanged during new repairs; idempotent');
}finally{await db.end();}
