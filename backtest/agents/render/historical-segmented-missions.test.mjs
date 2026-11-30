import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import pg from 'pg';
import {VERSION,approvedMissionPlan,missionSlot,initializeMissionQueue,claimMission,finishMission,runSegmentMissionTick} from './historical-segmented-missions.mjs';
import {completeAuditGate} from './historical-segmented-input.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const flags={CJ_SEGMENT_STREAM_MISSIONS_ENABLED:'1',CJ_HISTORICAL_SEGMENT_STREAM_ARCHIVE_ENABLED:'1',CJ_HISTORICAL_SEGMENT_STREAM_ENABLED:'1',CJ_HISTORICAL_SEGMENTED_INPUT_ENABLED:'1',CJ_HISTORICAL_SEGMENT_FROZEN_ENABLED:'1',CJ_HISTORICAL_SEGMENT_STATE_DETAIL_ENABLED:'1'};
const job=(symbol='BTCUSDT')=>({exchange:'BITUNIX',symbol,timeframe:'1d',mode:'frozen',segmentIndex:0,manifestSha256:'a'.repeat(64),baselineReportSha256:'b'.repeat(64)});
function env(jobs=[job(),job('ETHUSDT')]){const raw=JSON.stringify({protocol:VERSION,jobs});return {...flags,CJ_SEGMENT_STREAM_MISSION_PLAN:raw,CJ_SEGMENT_STREAM_MISSION_APPROVED_SHA:sha(raw)};}
const t=new Date('2026-11-30T17:15:00Z'),slot=missionSlot(t);
test('approved plan exact bytes, bounded daily pilot, duplicate or unsupported mission rejected',()=>{
 const e=env(),p=approvedMissionPlan(e);assert.equal(p.jobs.length,2);assert.equal(p.hash,e.CJ_SEGMENT_STREAM_MISSION_APPROVED_SHA);
 assert.equal(approvedMissionPlan({}),null);assert.equal(approvedMissionPlan({...e,CJ_HISTORICAL_SEGMENT_STATE_DETAIL_ENABLED:'0'}),null);assert.throws(()=>approvedMissionPlan({...e,CJ_SEGMENT_STREAM_MISSION_PLAN:e.CJ_SEGMENT_STREAM_MISSION_PLAN+' '}),/APPROVAL_SHA/);
 assert.throws(()=>approvedMissionPlan(env([job(),job()])),/DUPLICATE/);
 assert.throws(()=>approvedMissionPlan(env([{...job(),exchange:'BINANCE_UM'}])),/JOB_SCOPE/);
 assert.throws(()=>approvedMissionPlan(env([{...job(),timeframe:'15m'}])),/JOB_SCOPE/);
 assert.throws(()=>approvedMissionPlan(env([job(),job('ETHUSDT'),job('SOLUSDT'),job('HYPEUSDT')])),/PLAN_SCOPE/);
});
test('existing idle hour, opt-in and complete global audit required before any mission DB writes',async()=>{
 const no={query(){throw Error('unexpected query')},connect(){throw Error('unexpected connect')}};
 assert.equal(slot,'2026-11-30T17:00:00.000Z');assert.equal(missionSlot(t,1),null);assert.equal(missionSlot(new Date('2026-11-30T17:16:00Z')),null);
 assert.equal((await runSegmentMissionTick(no,t,{env:{}})).status,'MISSION_DISABLED');
 assert.equal((await runSegmentMissionTick(no,t,{env:env(),completed:1})).status,'MISSION_NOT_IDLE_SLOT');
 const incomplete={query:async(sql)=>{assert.ok(sql.includes('cj_historical_integrity_audit'));return {rows:[]};},connect:no.connect};
 assert.equal((await runSegmentMissionTick(incomplete,t,{env:env()})).status,'MISSION_AWAITING_COMPLETE_AUDIT');
 const units=[{id:'a'},{id:'b'}],db={query:async()=>({rows:[{id:'a',status:'VERIFIED'},{id:'b',status:'VERIFIED'}]})};
 assert.equal((await completeAuditGate(db,units,'c')).complete,true);
 assert.equal((await completeAuditGate({query:async()=>({rows:[{id:'a',status:'VERIFIED'},{id:'c',status:'VERIFIED'}]})},units,'c')).complete,false);
});
test('PostgreSQL 18 queue: one claim per idle hour, expired lease reclaim, stale lease refusal, durable completion and no duplicate seeding',{skip:!process.env.CJ_TEST_POSTGRES_URL},async()=>{
 const pool=new pg.Pool({connectionString:process.env.CJ_TEST_POSTGRES_URL,max:4}),plan=approvedMissionPlan(env());
 const s2='2026-11-30T18:00:00.000Z',s3='2026-11-30T19:00:00.000Z',s4='2026-11-30T20:00:00.000Z';
 const receipt={status:'MISSION_REPORT_AND_DETAILS_VERIFIED',id:'d'.repeat(64),reportSha256:'e'.repeat(64),detailId:sha(JSON.stringify(['CJ_SEGMENT_STATE_DETAIL_V1','e'.repeat(64),'INDEX',null,null])),detailReportSha256:'f'.repeat(64),noTrainingExport:true};
 try{
  await initializeMissionQueue(pool,plan);await initializeMissionQueue(pool,plan);
  const claims=await Promise.all([claimMission(pool,plan,slot),claimMission(pool,plan,slot)]);
  assert.equal(claims.filter(Boolean).length,1);const first=claims.find(Boolean);assert.equal(first.symbol,'BTCUSDT');
  assert.equal(await claimMission(pool,plan,s2),null);
  await pool.query("UPDATE cj_segment_stream_missions SET lease_until=now()-interval '1 minute' WHERE plan_sha=$1 AND id=$2",[plan.hash,first.id]);
  const resumed=await claimMission(pool,plan,s2);assert.equal(resumed.id,first.id);assert.equal(resumed.attempts,2);
  await assert.rejects(()=>finishMission(pool,plan,first,receipt),/LEASE_LOST/);
  const done=await finishMission(pool,plan,resumed,receipt);assert.equal(done.status,'COMPLETED');assert.equal(done.paidCalls,0);assert.equal(done.detailArchiveId,receipt.detailId);assert.equal(await claimMission(pool,plan,s2),null);
  const second=await claimMission(pool,plan,s3);assert.equal(second.symbol,'ETHUSDT');
  const retry=await finishMission(pool,plan,second,{status:'STREAM_ARCHIVE_PAUSED_MEMORY'});assert.equal(retry.status,'RETRY');
  await pool.query("UPDATE cj_segment_stream_missions SET lease_until=now()-interval '1 minute' WHERE plan_sha=$1 AND id=$2",[plan.hash,second.id]);
  const last=await claimMission(pool,plan,s4);assert.equal(last.id,second.id);
  assert.equal((await finishMission(pool,plan,last,receipt)).status,'COMPLETED');
  assert.equal(await claimMission(pool,plan,'2026-11-30T21:00:00.000Z'),null);
  const q=await pool.query("SELECT status,report,trim(report_sha) AS sha FROM cj_segment_stream_missions WHERE plan_sha=$1",[plan.hash]);
  assert.equal(q.rowCount,2);assert.ok(q.rows.every(r=>r.status==='COMPLETED'&&sha(r.report)===r.sha&&JSON.parse(r.report).noTrainingExport));
 }finally{await pool.end();}
});
