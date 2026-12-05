import pg from 'pg';import assert from 'node:assert/strict';import {CANDIDATES,planCandidate,EXPANSION_LISTING_MS} from './level6-expansion-plan.mjs';import {initializeExpansionQueue,runExpansionBatch,AVAX_15M_REGULAR_PROOF,dec03Proof} from './level6-expansion-worker.mjs';
const plan={admissionReady:true,closedLoop:true,projection:{withinGuard:true,projectedBytes:2000000000,thresholdBytes:7000000000},expectedNewBars:638750,candidates:CANDIDATES.map(symbol=>planCandidate({symbol,status:'METADATA_VALID',launchMs:EXPANSION_LISTING_MS,quotePrecision:4,priceStep:.0001}))};
const db=new pg.Pool({connectionString:process.env.CJ_TEST_POSTGRES_URL,max:2});
try{await initializeExpansionQueue(db,plan);await initializeExpansionQueue(db,plan,true);
 for(const p of [AVAX_15M_REGULAR_PROOF]){
  assert.ok(dec03Proof(p,p.older));assert.equal(dec03Proof({...p,startMs:p.startMs+1},p.older),null);
  const q=await db.query("UPDATE cj_l6_expansion_windows SET status='RETRY',attempts=1,lease_until=now()+interval '1 hour',error='EXPANSION_SOURCE_OHLC_PROVENANCE_OR_CONTINUITY_FAILED' WHERE id=$1 RETURNING id",[p.id]);assert.equal(q.rowCount,1);
  const snapshot=async()=>(await db.query("SELECT trim(id) AS id,status,attempts FROM cj_l6_expansion_windows WHERE id<>$1 ORDER BY id",[p.id])).rows;
  const before=await snapshot();
  const r=await runExpansionBatch(db,{limit:1,preflight:async()=>plan,older:p.older,preferDec03Repair:true});console.log('CJ_DEC05_AVAX_PG '+JSON.stringify(r));assert.equal(r.inserted,480);assert.equal(r.samples[0].windowId,p.id);assert.equal(r.samples[0].repair,'DEC05_AVAX_15M_REGULAR_EXACT_ANCHOR_CHAIN');assert.equal(r.samples[0].sourceSha256,p.rawSha);assert.deepEqual(await snapshot(),before);
  assert.deepEqual((await db.query("SELECT status,attempts,trim(source_sha256) AS sha FROM cj_l6_expansion_windows WHERE id=$1",[p.id])).rows,[{status:'VERIFIED',attempts:2,sha:p.rawSha}]);
 }
 assert.equal((await db.query('SELECT count(*)::int AS n FROM cj_historical_candles')).rows[0].n,480);
 console.log('CJ_DEC05_AVAX_PG PASS 480 canonical rows, unrelated queues unchanged');
}finally{await db.end();}
