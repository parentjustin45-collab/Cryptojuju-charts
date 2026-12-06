import assert from 'node:assert/strict';
import pg from 'pg';
import {COHORT3_VERSION,COHORT3_TARGET,COHORT3_SYMBOLS,cohort3Allowed,cohort3Windows,runCohort3Preflight} from './bitunix-cohort3-plan.mjs';
import {initializeExpansionQueue,runExpansionBatch,VERSION,OLDER_VERSION} from './level6-expansion-worker.mjs';
import {CANDIDATES,planCandidate,EXPANSION_LISTING_MS} from './level6-expansion-plan.mjs';
import {fetchBitunixDataPilot} from '../bitunix-data-pilot.mjs';
import {validateHistoricalSource} from './historical-library.mjs';
const jobs=cohort3Windows(),first=jobs[0];
assert.equal(jobs.reduce((n,j)=>n+j.bars,0),785089);
assert.equal(new Set(jobs.map(j=>j.id)).size,jobs.length);
assert.equal(new Set(jobs.map(j=>j.symbol+'|'+j.timeframe)).size,25);
assert.ok(jobs.every(j=>COHORT3_SYMBOLS.includes(j.symbol)&&cohort3Allowed(j.symbol,j.timeframe,j.startMs,j.endMs,3)&&j.bars>=4&&j.bars<=480));
for(const s of COHORT3_SYMBOLS)for(const tf of ['1d','4h','1h','30m','15m']){const a=jobs.filter(j=>j.symbol===s&&j.timeframe===tf);assert.ok(a.every((j,i)=>!i||a[i-1].endMs===j.startMs));}
assert.equal(cohort3Allowed(first.symbol,first.timeframe,first.startMs-86400000,first.endMs,3),false);
assert.equal(cohort3Allowed('BTCUSDT',first.timeframe,first.startMs,first.endMs,3),false);
await assert.rejects(()=>fetchBitunixDataPilot({symbol:first.symbol,timeframe:first.timeframe,closedBars:4,historicalEndExclusiveMs:first.startMs+4*86400000,fetchPage:async()=>{throw Error('must not fetch');}}),/Pilot restricted/);
await assert.rejects(()=>fetchBitunixDataPilot({symbol:first.symbol,timeframe:first.timeframe,closedBars:4,historicalEndExclusiveMs:first.startMs+3*86400000,expansionOnly:true,cohort3Only:true,fetchPage:async()=>{throw Error('must not fetch');}}),/COHORT3_FETCH_SCOPE/);
assert.throws(()=>validateHistoricalSource({market:{symbol:'BTCUSDT',timeframe:'1d'}}, {},{expansionOnly:true,cohort3Only:true}),/COHORT3_INGEST_SCOPE/);
const db=new pg.Pool({connectionString:process.env.CJ_TEST_POSTGRES_URL,max:2});
const p={admissionReady:true,closedLoop:true,projection:{withinGuard:true,projectedBytes:2000000000,thresholdBytes:7000000000},expectedNewBars:638750,candidates:CANDIDATES.map(symbol=>planCandidate({symbol,status:'METADATA_VALID',launchMs:EXPANSION_LISTING_MS,quotePrecision:4,priceStep:.0001}))};
try{
 await initializeExpansionQueue(db,p);await initializeExpansionQueue(db,p,true);
 await db.query("CREATE TABLE IF NOT EXISTS cj_binance_um_archive_queue (bars int,status text)");
 await db.query("CREATE TABLE IF NOT EXISTS cj_older_history_windows (bars int,status text)");
 assert.equal((await runCohort3Preflight(db,{fetchImpl:async()=>{throw Error('must not fetch');}})).status,'COHORT3_WAIT_PREVIOUS');
 await db.query("UPDATE cj_l6_expansion_windows SET status='VERIFIED' WHERE protocol=ANY($1::text[])",[[VERSION,OLDER_VERSION]]);
 const snap=async()=>(await db.query("SELECT trim(id) AS id,protocol,status,attempts,bars FROM cj_l6_expansion_windows WHERE protocol<>$1 ORDER BY id",[COHORT3_VERSION])).rows;
 const before=await snap();assert.equal(before.length,1630);
 const p3=await runCohort3Preflight(db);console.log('CJ_COHORT3_PREFLIGHT_TEST '+JSON.stringify(p3));assert.equal(p3.admissionReady,true);
 const r=await runExpansionBatch(db,{cohort3:true,limit:1});console.log('CJ_COHORT3_REAL_PG '+JSON.stringify(r));
 assert.equal(r.protocol,COHORT3_VERSION);assert.equal(r.targetBars,COHORT3_TARGET);assert.equal(r.verifiedBars,first.bars);assert.equal(r.inserted,first.bars);
 assert.equal(r.samples[0].symbol,first.symbol);assert.equal(r.samples[0].status,'VERIFIED');
 assert.deepEqual(await snap(),before);
 const count=await db.query("SELECT count(*)::int AS n FROM cj_historical_candles");assert.equal(count.rows[0].n,first.bars);
 const q=await db.query("SELECT status,attempts,trim(source_sha256) AS sha FROM cj_l6_expansion_windows WHERE id=$1",[first.id]);assert.equal(q.rows[0].status,'VERIFIED');assert.equal(q.rows[0].attempts,1);assert.match(q.rows[0].sha,/^[a-f0-9]{64}$/);
 // Re-initialization is idempotent and never resets verified or unrelated rows.
 await initializeExpansionQueue(db,p3,false,true);assert.deepEqual(await snap(),before);
 const q2=await db.query("SELECT count(*)::int AS n,sum(bars)::int AS bars FROM cj_l6_expansion_windows WHERE protocol=$1",[COHORT3_VERSION]);assert.equal(q2.rows[0].n,jobs.length);assert.equal(q2.rows[0].bars,COHORT3_TARGET);
 console.log('CJ_COHORT3_PG PASS '+JSON.stringify({windows:jobs.length,targetBars:COHORT3_TARGET,liveVerifiedBars:first.bars,priorWindowsPreserved:before.length,noTrading:true}));
}finally{await db.end();}
