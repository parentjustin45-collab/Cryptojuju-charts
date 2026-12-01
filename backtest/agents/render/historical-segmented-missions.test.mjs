import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import pg from 'pg';
import {VERSION,FOUR_HOUR_PROOF,NEXT_TIMEFRAMES,approvedMissionPlan,missionSlot,initializeMissionQueue,claimMission,finishMission,runSegmentMissionTick} from './historical-segmented-missions.mjs';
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
 assert.throws(()=>approvedMissionPlan(env([{...job(),timeframe:'15m'}])),/SEQUENCE_ORDER/);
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

const sequenceJobs=NEXT_TIMEFRAMES.map((timeframe,i)=>({...job(),timeframe,expectedArchiveId:String(i+1).repeat(64),priorReceiptSha256:FOUR_HOUR_PROOF.receiptSha}));
const sequenceEnv=(jobs=sequenceJobs)=>({...env(jobs),CJ_HISTORICAL_SEGMENT_STATE_STREAM_ENABLED:'1'});
test('three exact BTC long timeframes must be ordered and bind completed 4h receipt',()=>{
 const p=approvedMissionPlan(sequenceEnv());assert.equal(p.sequential,true);assert.deepEqual(p.jobs.map(j=>j.timeframe),NEXT_TIMEFRAMES);
 assert.throws(()=>approvedMissionPlan(sequenceEnv([...sequenceJobs].reverse())),/SEQUENCE_ORDER/);
 assert.throws(()=>approvedMissionPlan(sequenceEnv(sequenceJobs.slice(0,2))),/SEQUENCE_ORDER/);
 assert.throws(()=>approvedMissionPlan(sequenceEnv(sequenceJobs.map(j=>({...j,priorReceiptSha256:'0'.repeat(64)})))),/LONG_SCOPE/);
 assert.throws(()=>approvedMissionPlan({...sequenceEnv(),CJ_HISTORICAL_SEGMENT_STATE_STREAM_ENABLED:'0'}),/LONG_SCOPE/);
});
test('PostgreSQL strict sequence cannot skip retry, blocked predecessor or unverified next id',{skip:!process.env.CJ_TEST_POSTGRES_URL},async()=>{
 const pool=new pg.Pool({connectionString:process.env.CJ_TEST_POSTGRES_URL,max:2}),p=approvedMissionPlan(sequenceEnv());
 const [a,b,c]=p.jobs,slots=Array.from({length:7},(_,i)=>new Date(Date.UTC(2026,11,1,i)).toISOString());
 const receipt=j=>({status:'MISSION_REPORT_AND_DETAILS_VERIFIED',id:j.expectedArchiveId,reportSha256:'e'.repeat(64),detailId:sha(JSON.stringify(['CJ_STREAM_STATE_DETAIL_V2','e'.repeat(64),'INDEX',null,null])),detailReportSha256:'f'.repeat(64),noTrainingExport:true});
 try{
  await initializeMissionQueue(pool,p);
  assert.equal(await claimMission(pool,p,slots[0],b.id),null);
  assert.equal(await claimMission(pool,p,slots[0]),null);
  const first=await claimMission(pool,p,slots[0],a.id);assert.equal(first.id,a.id);
  assert.equal((await finishMission(pool,p,first,{status:'TEST_RETRY'})).status,'RETRY');
  assert.equal(await claimMission(pool,p,slots[1],b.id),null);
  assert.equal(await claimMission(pool,p,slots[1],a.id),null);
  await pool.query("UPDATE cj_segment_stream_missions SET lease_until=now()-interval '1 minute' WHERE plan_sha=$1 AND id=$2",[p.hash,a.id]);
  const again=await claimMission(pool,p,slots[2],a.id);assert.equal(again.attempts,2);assert.equal((await finishMission(pool,p,again,receipt(a))).status,'COMPLETED');
  assert.equal(await claimMission(pool,p,slots[2],b.id),null);assert.equal(await claimMission(pool,p,slots[3],c.id),null);
  const second=await claimMission(pool,p,slots[3],b.id);assert.equal(second.id,b.id);
  await pool.query("UPDATE cj_segment_stream_missions SET attempts=3 WHERE plan_sha=$1 AND id=$2",[p.hash,b.id]);
  assert.equal((await finishMission(pool,p,{...second,attempts:3},{status:'TEST_BLOCK'})).status,'BLOCKED');
  assert.equal(await claimMission(pool,p,slots[4],c.id),null);
  const q=await pool.query("SELECT status,attempts FROM cj_segment_stream_missions WHERE plan_sha=$1 ORDER BY priority",[p.hash]);
  assert.deepEqual(q.rows.map(x=>x.status),['COMPLETED','BLOCKED','PENDING']);assert.equal(q.rows[2].attempts,0);
 }finally{await pool.end();}
});
