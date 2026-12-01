import pg from 'pg';import assert from 'node:assert/strict';import {CANDIDATES,planCandidate,EXPANSION_LISTING_MS} from './level6-expansion-plan.mjs';import {runExpansionBatch,VERSION,OLDER_VERSION,initializeExpansionQueue,olderExpansionWindows} from './level6-expansion-worker.mjs';
const plan={admissionReady:true,closedLoop:true,projection:{withinGuard:true,projectedBytes:2000000000,thresholdBytes:7000000000},expectedNewBars:638750,candidates:CANDIDATES.map(symbol=>planCandidate({symbol,status:'METADATA_VALID',launchMs:EXPANSION_LISTING_MS,quotePrecision:4,priceStep:.0001}))};
const db=new pg.Pool({connectionString:process.env.DATABASE_URL,max:2});
try {
 await initializeExpansionQueue(db,plan);
 const before=(await db.query("SELECT trim(id) AS id,symbol,timeframe,start_ms,end_ms,status FROM cj_l6_expansion_windows WHERE protocol=$1 ORDER BY id",[VERSION])).rows;assert.equal(before.length,1340);
 const a=await runExpansionBatch(db,{older:true,limit:1,preflight:async()=>plan});console.log('CJ_BITUNIX_OLDER_TEST_FIRST '+JSON.stringify(a));assert.equal(a.verifiedBars,147);assert.equal(a.inserted,147);assert.equal(a.targetBars,131610);
 const b=await runExpansionBatch(db,{older:true,limit:1,preflight:async()=>plan});console.log('CJ_BITUNIX_OLDER_TEST_SECOND '+JSON.stringify(b));assert.equal(b.verifiedBars,294);assert.equal(b.inserted,147);
 const after=(await db.query("SELECT trim(id) AS id,symbol,timeframe,start_ms,end_ms,status FROM cj_l6_expansion_windows WHERE protocol=$1 ORDER BY id",[VERSION])).rows;assert.deepEqual(after,before);
 const q=await db.query("SELECT count(*)::int AS n FROM cj_l6_expansion_windows WHERE protocol=$1",[OLDER_VERSION]);assert.equal(q.rows[0].n,290);
 const totals=await db.query('SELECT count(*)::int AS n FROM cj_historical_candles');assert.equal(totals.rows[0].n,294);
 const receipts=await db.query("SELECT count(*)::int AS n FROM cj_historical_source_receipts WHERE status='VERIFIED_TWO_READS'");assert.equal(receipts.rows[0].n,2);
 const evidence=await db.query('SELECT count(*)::int AS n FROM cj_historical_backfill_evidence');assert.equal(evidence.rows[0].n,2);
 console.log('CJ_BITUNIX_OLDER_PG_INTEGRATION PASS');
}finally{await db.end();}
