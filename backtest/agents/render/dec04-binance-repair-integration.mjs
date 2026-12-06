import assert from 'node:assert/strict';import pg from 'pg';
import {initBinance,planArchives,PROTOCOL,EXPANSION_PROTOCOL,COHORT3_PROTOCOL,runBinanceBatch} from './binance-library.mjs';
import {runDec04Repair} from './dec04-binance-repair.mjs';
import {DEC04_KEYS,LTC_4H_KEYS,DEC05_KEYS,TRX_1H_KEYS,LTC_30M_KEYS,TRX_30M_KEYS,FINAL_15M_KEYS,dec04ArchiveProof,repairScope,requireRepairProof} from './binance-xrp-repair-scope.mjs';
import {replayCanonicalBinanceReceipt} from './binance-composite-integration.mjs';
const db=new pg.Pool({connectionString:process.env.CJ_TEST_POSTGRES_URL,max:2});
const env={CJ_BINANCE_EXPANSION_ENABLED:'1',CJ_BINANCE_GAP_MERGE_ENABLED:'1',CJ_BINANCE_COMPOSITE_INTEGRATION_ENABLED:'1'};
try{
 await initBinance(db,PROTOCOL);await initBinance(db,EXPANSION_PROTOCOL);await initBinance(db,COHORT3_PROTOCOL);
 const jobs=planArchives(COHORT3_PROTOCOL).filter(j=>DEC04_KEYS.includes(j.key));assert.equal(jobs.length,20);assert.equal(jobs.reduce((s,j)=>s+j.bars,0),20300);assert.equal(FINAL_15M_KEYS.length,4);assert.equal(jobs.filter(j=>FINAL_15M_KEYS.includes(j.key)).reduce((s,j)=>s+j.bars,0),11136);assert.equal(TRX_30M_KEYS.length,2);assert.equal(jobs.filter(j=>TRX_30M_KEYS.includes(j.key)).reduce((s,j)=>s+j.bars,0),2784);assert.equal(LTC_30M_KEYS.length,2);assert.equal(jobs.filter(j=>LTC_30M_KEYS.includes(j.key)).reduce((s,j)=>s+j.bars,0),2784);assert.equal(TRX_1H_KEYS.length,2);assert.equal(jobs.filter(j=>TRX_1H_KEYS.includes(j.key)).reduce((s,j)=>s+j.bars,0),1392);assert.equal(DEC05_KEYS.length,4);assert.equal(jobs.filter(j=>DEC05_KEYS.includes(j.key)).reduce((s,j)=>s+j.bars,0),1740);assert.equal(LTC_4H_KEYS.length,2);assert.equal(jobs.filter(j=>LTC_4H_KEYS.includes(j.key)).reduce((s,j)=>s+j.bars,0),348);
 for(const j of jobs){assert.ok(dec04ArchiveProof(j));assert.equal(repairScope(j,PROTOCOL),false);assert.equal(repairScope(j,EXPANSION_PROTOCOL),false);assert.throws(()=>dec04ArchiveProof({...j,bars:1}),/DEC04_TARGET_SCOPE/);assert.throws(()=>requireRepairProof(j,[],{rows:[],recoveredBars:0}),/DEC04_APPROVED_PROOF_CHANGED/);}
 // Preserve existing native receipts as well as earlier composite receipts from the preceding XRP integration test.
 const snap=async(exclude=DEC04_KEYS)=>({queues:(await db.query("SELECT archive_key,protocol,status,attempts FROM cj_binance_um_archive_queue WHERE NOT(archive_key=ANY($1::text[])) ORDER BY archive_key",[exclude])).rows,receipts:(await db.query("SELECT archive_key,zip_sha256,sequence_sha256,bars,receipt_kind FROM cj_binance_um_receipts WHERE NOT(archive_key=ANY($1::text[])) ORDER BY archive_key",[exclude])).rows,candles:(await db.query("SELECT symbol,timeframe,open_ms,candle_sha256 FROM cj_binance_um_candles WHERE NOT(archive_key=ANY($1::text[])) ORDER BY symbol,timeframe,open_ms",[exclude])).rows});
 // init receipt_kind even in API gate running this test by itself.
 const {initCompositeIntegration}=await import('./binance-composite-integration.mjs');
 await db.query("CREATE TABLE IF NOT EXISTS cj_binance_gap_composites (id char(64) PRIMARY KEY,archive_key text UNIQUE NOT NULL,status text NOT NULL,report text,report_sha256 char(64),created_at timestamptz NOT NULL DEFAULT now())");
 await initCompositeIntegration(db);
 await runBinanceBatch(db,{protocol:PROTOCOL,limit:1});
 const before=await snap();assert.equal(before.queues.length,5905);
 const oldKeys=DEC04_KEYS.filter(k=>!DEC05_KEYS.includes(k)&&!TRX_1H_KEYS.includes(k)&&!LTC_30M_KEYS.includes(k)&&!TRX_30M_KEYS.includes(k)&&!FINAL_15M_KEYS.includes(k));
 const q=await db.query("UPDATE cj_binance_um_archive_queue SET status='RETRY',attempts=2,lease_until=now()+interval '1 hour',error='ARCHIVE_TARGET_GAP' WHERE archive_key=ANY($1::text[]) RETURNING archive_key",[oldKeys]);assert.equal(q.rowCount,6);
 const check=async j=>{const v=await runDec04Repair(db,{env});assert.equal(v.staged.status,'COMPOSITE_VERIFIED_STAGED');assert.equal(v.canonical.status,'BINANCE_COMPOSITE_CANONICAL_VERIFIED');assert.equal(v.canonical.archiveKey,j.key);assert.equal(v.canonical.readerReplayVerified,true);assert.equal(v.canonical.sequenceSha256,dec04ArchiveProof(j).sequence);assert.equal(v.canonical.insertedBars,j.bars);console.log('CJ_DEC05_PG '+JSON.stringify(v.canonical));};
 for(const j of jobs.filter(j=>oldKeys.includes(j.key)))await check(j);
 const prior=await snap(DEC05_KEYS);assert.equal(prior.queues.length,5921);
 const newq=await db.query("UPDATE cj_binance_um_archive_queue SET status='RETRY',attempts=2,lease_until=now()+interval '1 hour',error='ARCHIVE_TARGET_GAP' WHERE archive_key=ANY($1::text[]) RETURNING archive_key",[DEC05_KEYS]);assert.equal(newq.rowCount,4);
 for(const j of jobs.filter(j=>DEC05_KEYS.includes(j.key)))await check(j);
 assert.deepEqual(await snap(DEC05_KEYS),prior);
 assert.deepEqual(await snap(),before);
 const previousTen=await snap(TRX_1H_KEYS);assert.equal(previousTen.queues.length,5923);
 const trxq=await db.query("UPDATE cj_binance_um_archive_queue SET status='RETRY',attempts=2,lease_until=now()+interval '1 hour',error='ARCHIVE_TARGET_GAP' WHERE archive_key=ANY($1::text[]) RETURNING archive_key",[TRX_1H_KEYS]);assert.equal(trxq.rowCount,2);
 for(const j of jobs.filter(j=>TRX_1H_KEYS.includes(j.key)))await check(j);
 assert.deepEqual(await snap(TRX_1H_KEYS),previousTen);
 const previousTwelve=await snap(LTC_30M_KEYS);assert.equal(previousTwelve.queues.length,5923);
 const ltcq=await db.query("UPDATE cj_binance_um_archive_queue SET status='RETRY',attempts=2,lease_until=now()+interval '1 hour',error='ARCHIVE_TARGET_GAP' WHERE archive_key=ANY($1::text[]) RETURNING archive_key",[LTC_30M_KEYS]);assert.equal(ltcq.rowCount,2);
 for(const j of jobs.filter(j=>LTC_30M_KEYS.includes(j.key)))await check(j);
 assert.deepEqual(await snap(LTC_30M_KEYS),previousTwelve);
 const previousFourteen=await snap(TRX_30M_KEYS);assert.equal(previousFourteen.queues.length,5923);
 const trx30q=await db.query("UPDATE cj_binance_um_archive_queue SET status='RETRY',attempts=2,lease_until=now()+interval '1 hour',error='ARCHIVE_TARGET_GAP' WHERE archive_key=ANY($1::text[]) RETURNING archive_key",[TRX_30M_KEYS]);assert.equal(trx30q.rowCount,2);
 for(const j of jobs.filter(j=>TRX_30M_KEYS.includes(j.key)))await check(j);
 assert.deepEqual(await snap(TRX_30M_KEYS),previousFourteen);
 const previousSixteen=await snap(FINAL_15M_KEYS);assert.equal(previousSixteen.queues.length,5921);
 const finalq=await db.query("UPDATE cj_binance_um_archive_queue SET status='RETRY',attempts=3,lease_until=now()+interval '1 hour',error='ARCHIVE_TARGET_GAP' WHERE archive_key=ANY($1::text[]) RETURNING archive_key",[FINAL_15M_KEYS]);assert.equal(finalq.rowCount,4);
 for(const j of jobs.filter(j=>FINAL_15M_KEYS.includes(j.key)))await check(j);
 assert.deepEqual(await snap(FINAL_15M_KEYS),previousSixteen);
 const done=await db.query("SELECT status,attempts FROM cj_binance_um_archive_queue WHERE archive_key=ANY($1::text[])",[DEC04_KEYS]);assert.equal(done.rowCount,20);assert.ok(done.rows.every(r=>r.status==='VERIFIED'&&[2,3].includes(r.attempts)));const attempts=await db.query("SELECT archive_key,attempts FROM cj_binance_um_archive_queue WHERE archive_key=ANY($1::text[])",[DEC04_KEYS]);assert.ok(attempts.rows.every(r=>r.attempts===(FINAL_15M_KEYS.includes(r.archive_key)?3:2)));
 for(const j of jobs){const r=await db.query("SELECT trim(zip_sha256) AS digest,trim(sequence_sha256) AS seq,zip_bytes,bars,receipt_kind FROM cj_binance_um_receipts WHERE archive_key=$1",[j.key]);assert.equal((await replayCanonicalBinanceReceipt(db,j,r.rows[0])).rows.length,j.bars);}
 assert.equal((await runDec04Repair(db,{env})).status,'DEC04_REPAIR_COMPLETE');assert.deepEqual(await snap(FINAL_15M_KEYS),previousSixteen);
 assert.deepEqual(await snap(),before);
 assert.equal((await db.query("SELECT count(*)::int AS n FROM cj_binance_um_candles WHERE archive_key=ANY($1::text[])",[DEC04_KEYS])).rows[0].n,20300);
 console.log('CJ_DEC06_FINAL_FOUR_PG PASS 11136 new canonical bars; 9164 prior composite rows preserved; 5921 unrelated queue rows unchanged; idempotent');
}finally{await db.end();}
