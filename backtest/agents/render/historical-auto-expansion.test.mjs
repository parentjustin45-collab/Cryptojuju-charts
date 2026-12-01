import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {SCOPE,PLAN_SHA,makeAdmission,enabled,runApprovedExpansionTick} from './historical-auto-expansion.mjs';
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
test('bounded ordered 19 cases; never BTC or ETH daily; exact approval only',async()=>{
 assert.equal(SCOPE.length,19);assert.deepEqual(SCOPE[0],{exchange:'BITUNIX',symbol:'ETHUSDT',timeframe:'4h'});assert.equal(SCOPE.at(-1).symbol,'1000PEPEUSDT');assert.equal(SCOPE.at(-1).timeframe,'15m');assert.equal(new Set(SCOPE.map(x=>x.symbol+x.timeframe)).size,19);
 assert.equal(enabled({CJ_SEGMENT_AUTO_EXPANSION_ENABLED:'1',CJ_SEGMENT_AUTO_EXPANSION_APPROVED_SHA:PLAN_SHA}),false);
 const no={query(){throw Error('UNEXPECTED_DB')}};assert.equal((await runApprovedExpansionTick(no,new Date('2026-12-01T12:15:00Z'),{env:{}})).status,'AUTO_EXPANSION_DISABLED');assert.equal((await runApprovedExpansionTick(no,new Date('2026-12-01T12:16:00Z'))).status,'AUTO_EXPANSION_NOT_IDLE_SLOT');
});
test('admission binds each segment and excludes short context explicitly; changed identity refused',()=>{
 const pair=SCOPE[0],segments=[{bars:5280},{bars:20},{bars:1000}],m={...pair,status:'AUDITED_SEGMENT_MANIFEST_VERIFIED',manifestSha256:'a'.repeat(64),targetBars:6302,verifiedBars:6300,excludedBars:2,segments};
 const proposals=[0,2].map(i=>{const p={...pair,segmentIndex:i,manifestSha256:m.manifestSha256,detailRoute:i===0?'LONG_V2':'SHORT_V1',segment:segments[i],expectedParentArchiveId:'b'.repeat(64),baselineReportSha256:'c'.repeat(64),noExecution:true,noTrading:true,noTrainingExport:true};return {status:'EXPANSION_PROPOSAL_NOT_APPROVED',proposal:p,proposalSha256:sha(p),storage:{warning:false}}});
 const a=makeAdmission(pair,0,m,proposals);assert.equal(a.jobs.length,2);assert.equal(a.jobs[1].segmentIndex,2);assert.equal(a.insufficient[0].bars,20);assert.equal(a.excludedBars,2);assert.equal(a.jobs[0].detailRoute,'LONG_V2');
 assert.throws(()=>makeAdmission(pair,0,m,[{...proposals[0],proposalSha256:'0'.repeat(64)},proposals[1]]),/PROPOSAL/);
 assert.throws(()=>makeAdmission(SCOPE[1],0,m,proposals),/MANIFEST/);
});

import pg from 'pg';
import {ETH_PROOF} from './historical-auto-expansion.mjs';
const flagKeys=['CJ_SEGMENT_STREAM_MISSIONS_ENABLED','CJ_HISTORICAL_SEGMENT_STREAM_ARCHIVE_ENABLED','CJ_HISTORICAL_SEGMENT_STREAM_ENABLED','CJ_HISTORICAL_SEGMENTED_INPUT_ENABLED','CJ_HISTORICAL_SEGMENT_FROZEN_ENABLED','CJ_HISTORICAL_SEGMENT_STATE_DETAIL_ENABLED','CJ_HISTORICAL_SEGMENT_STATE_STREAM_ENABLED'];
const approved={...Object.fromEntries(flagKeys.map(k=>[k,'1'])),CJ_SEGMENT_AUTO_EXPANSION_ENABLED:'1',CJ_SEGMENT_AUTO_EXPANSION_APPROVED_SHA:PLAN_SHA,CJ_ARCHIVE_DISK_BUDGET_BYTES:'10000000000'};
test('PostgreSQL durable continuation: predecessor readback, ordered segments, restart, retry, no duplicate work', {skip:!process.env.CJ_TEST_POSTGRES_URL},async()=>{
 const pool=new pg.Pool({connectionString:process.env.CJ_TEST_POSTGRES_URL,max:4});
 const verified=[],executed=[],prepared=[];
 const opts={env:approved,rss:()=>100*1048576,gate:async()=>({complete:true}),
 manifestBuilder:async(db,p)=>{const pair={exchange:p.exchange,symbol:p.symbol,timeframe:p.timeframe},segments=p.timeframe==='4h'?[{bars:5280},{bars:20},{bars:1000}]:[{bars:21129}];return {...pair,status:'AUDITED_SEGMENT_MANIFEST_VERIFIED',manifestSha256:sha(pair),targetBars:segments.reduce((n,s)=>n+s.bars,0),verifiedBars:segments.reduce((n,s)=>n+s.bars,0),excludedBars:0,segments};},
 prepare:async(db,p)=>{const m=await p.manifestBuilder(),segment=m.segments[p.segmentIndex],proposal={exchange:p.exchange,symbol:p.symbol,timeframe:p.timeframe,segmentIndex:p.segmentIndex,manifestSha256:m.manifestSha256,detailRoute:segment.bars>2500?'LONG_V2':'SHORT_V1',segment,expectedParentArchiveId:sha([p.symbol,p.timeframe,p.segmentIndex]),baselineReportSha256:'b'.repeat(64),noExecution:true,noTrading:true,noTrainingExport:true};prepared.push([p.timeframe,p.segmentIndex]);return {status:'EXPANSION_PROPOSAL_NOT_APPROVED',proposal,proposalSha256:sha(proposal),storage:{warning:false}};},
 execute:async(db,j)=>{executed.push([j.timeframe,j.segmentIndex,j.attempts]);if(j.timeframe==='1h'&&j.attempts===1)return {status:'STREAM_ARCHIVE_PAUSED_MEMORY'};const reportSha256=sha(['report',j.id]);return {status:'MISSION_REPORT_AND_DETAILS_VERIFIED',id:j.expectedArchiveId,reportSha256,detailId:sha([j.detailRoute==='LONG_V2'?'CJ_STREAM_STATE_DETAIL_V2':'CJ_SEGMENT_STATE_DETAIL_V1',reportSha256,'INDEX',null,null]),detailReportSha256:'e'.repeat(64),noTrainingExport:true};},
 verifyShort:async(db,p,s)=>{verified.push([p.missionId,s.timeframe]);return {receiptSha256:p.receiptSha,paidCalls:0,noTrainingExport:true,archiveRows:3,pages:1,simulations:39};},
 verifyLong:async(db,p,s)=>{verified.push([p.missionId,s.timeframe]);return {receiptSha256:p.receiptSha,paidCalls:0,noTrainingExport:true,archiveRows:3,pages:1,simulations:39};}};
 const tick=hour=>runApprovedExpansionTick(pool,new Date('2026-12-01T'+hour+':15:00Z'),opts);
 try{
  const a=await tick('12');assert.equal(a.status,'AUTO_EXPANSION_COMPLETED');assert.equal(a.segmentIndex,0);assert.equal(a.completedPairs,6);assert.deepEqual(verified,[[ETH_PROOF.missionId,'1d']]);
  const same=await tick('12');assert.equal(same.status,'AUTO_EXPANSION_NO_CLAIM');assert.equal(executed.length,1);assert.equal(verified.length,2);
  const b=await tick('13');assert.equal(b.status,'AUTO_EXPANSION_COMPLETED');assert.equal(b.segmentIndex,2);assert.equal(b.completedPairs,7);assert.equal(b.insufficientContextBars,20);
  const c=await tick('14');assert.equal(c.status,'AUTO_EXPANSION_RETRY');assert.equal(c.pair.timeframe,'1h');assert.equal(verified.length,3);
  const retryWait=await tick('15');assert.equal(retryWait.status,'AUTO_EXPANSION_NO_CLAIM');
  await pool.query("UPDATE cj_segment_stream_missions SET lease_until=now()-interval '1 minute' WHERE plan_sha=$1 AND status='RETRY'",[PLAN_SHA]);
  const d=await tick('16');assert.equal(d.status,'AUTO_EXPANSION_COMPLETED');assert.equal(d.completedPairs,8);assert.deepEqual(executed,[['4h',0,1],['4h',2,1],['1h',0,1],['1h',0,2]]);assert.deepEqual(prepared,[['4h',0],['4h',2],['1h',0]]);
  await pool.query("UPDATE cj_segment_stream_missions SET report_sha=$2 WHERE plan_sha=$1 AND status='COMPLETED' AND priority=0",[PLAN_SHA,'f'.repeat(64)]);
  await assert.rejects(()=>tick('17'),/AUTO_EXPANSION_COMPLETED_RECEIPT/);assert.equal(executed.length,4);
 }finally{
  await pool.query('DELETE FROM cj_segment_expansion_readbacks WHERE plan_sha=$1',[PLAN_SHA]);
  await pool.query('DELETE FROM cj_segment_expansion_admissions WHERE plan_sha=$1',[PLAN_SHA]);
  await pool.query('DELETE FROM cj_segment_stream_missions WHERE plan_sha=$1',[PLAN_SHA]);
  await pool.end();
 }
});
