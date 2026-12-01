import pg from 'pg';import assert from 'node:assert/strict';import {CANDIDATES,planCandidate,EXPANSION_LISTING_MS} from './level6-expansion-plan.mjs';import {initializeExpansionQueue,runExpansionBatch,DOGE_REPAIR_ID,DOGE_REPAIR_SHA,VERSION} from './level6-expansion-worker.mjs';
const plan={admissionReady:true,closedLoop:true,projection:{withinGuard:true,projectedBytes:2000000000,thresholdBytes:7000000000},expectedNewBars:638750,candidates:CANDIDATES.map(symbol=>planCandidate({symbol,status:'METADATA_VALID',launchMs:EXPANSION_LISTING_MS,quotePrecision:4,priceStep:.0001}))};
const db=new pg.Pool({connectionString:process.env.DATABASE_URL,max:2});
try{await initializeExpansionQueue(db,plan);
 await db.query("UPDATE cj_l6_expansion_windows SET status='RETRY',attempts=1,lease_until=now()-interval '1 hour',error='EXPANSION_SOURCE_OHLC_PROVENANCE_OR_CONTINUITY_FAILED' WHERE id=$1",[DOGE_REPAIR_ID]);
 const snapshot=async()=>(await db.query('SELECT trim(id) AS id,status,attempts FROM cj_l6_expansion_windows WHERE id<>$1 ORDER BY id',[DOGE_REPAIR_ID])).rows;
 const before=await snapshot();
 const a=await runExpansionBatch(db,{limit:1,preflight:async()=>plan,preferDogeRepair:true});console.log('CJ_DOGE_REPAIR_PG '+JSON.stringify(a));assert.equal(a.verifiedBars,480);assert.equal(a.inserted,480);assert.equal(a.samples[0].windowId,DOGE_REPAIR_ID);assert.equal(a.samples[0].sourceSha256,DOGE_REPAIR_SHA);assert.deepEqual(await snapshot(),before);
 const q=await db.query("SELECT status,attempts,trim(source_sha256) AS sha FROM cj_l6_expansion_windows WHERE id=$1",[DOGE_REPAIR_ID]);assert.deepEqual(q.rows,[{status:'VERIFIED',attempts:2,sha:DOGE_REPAIR_SHA}]);
 const c=await db.query("SELECT count(*)::int AS n FROM cj_historical_candles WHERE symbol='DOGEUSDT' AND timeframe='30m'");assert.equal(c.rows[0].n,480);
 const e=await db.query("SELECT count(*)::int AS n FROM cj_historical_backfill_evidence");assert.equal(e.rows[0].n,1);
 const b=await runExpansionBatch(db,{limit:1,preflight:async()=>plan,preferDogeRepair:true});assert.notEqual(b.samples[0]?.symbol,'DOGEUSDT');assert.equal(b.samples[0]?.status,'VERIFIED');assert.equal((await db.query('SELECT attempts FROM cj_l6_expansion_windows WHERE id=$1',[DOGE_REPAIR_ID])).rows[0].attempts,2);
 console.log('CJ_DOGE_REPAIR_PG PASS');
}finally{await db.end();}
