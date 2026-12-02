/* Explicitly approved Daily Bitunix pilot, one mission per idle UTC hour.
 * Reuses the audit gate, frozen evaluator and persistent segment archive.
 * No hypothesis generation, no holdout export, no model calls.
 * Existing queue/lease pattern; separate namespace to protect old experiments. */
import {createHash,randomUUID} from 'node:crypto';
import {observePhase} from './pg-performance-observation.mjs';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {FIVE_CRYPTO_SYMBOLS} from './five-by-five.mjs';
import {historicalTargetFor} from './historical-period.mjs';
import {buildAuditedSegmentManifest,completeAuditGate} from './historical-segmented-input.mjs';
import {archiveVerifiedStreamManifest,streamArchiveIdentity} from './historical-segmented-stream-archive.mjs';
import {archiveVerifiedStateDetails,readIndex,MAX_BARS as DETAIL_LIMIT} from './historical-segmented-state-archive.mjs';
import {archiveVerifiedLongStateDetails,verifyIndex as verifyLongIndex} from './historical-segmented-state-stream-archive.mjs';
import {MAX_BARS as LONG_LIMIT} from './historical-segmented-pivot-compact.mjs';
import {readSegmentArchive,encodeVerifiedReport,verifyArchive} from './historical-segmented-archive.mjs';
import {PROTOCOL} from './prospective-validation.mjs';
import {storageBudget,storageState} from './storage-policy.mjs';
export const VERSION='CJ_SEGMENT_STREAM_MISSION_PILOT_V2';
const sha=x=>createHash('sha256').update(x).digest('hex'),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),need=(v,m)=>{if(!v)throw Error(m)};
const BASE='CJ_FIVE_INDICATOR_TWO_YEAR_REPLAY_V1_20261124';
const flags=['CJ_SEGMENT_STREAM_MISSIONS_ENABLED','CJ_HISTORICAL_SEGMENT_STREAM_ARCHIVE_ENABLED','CJ_HISTORICAL_SEGMENT_STREAM_ENABLED','CJ_HISTORICAL_SEGMENTED_INPUT_ENABLED','CJ_HISTORICAL_SEGMENT_FROZEN_ENABLED','CJ_HISTORICAL_SEGMENT_STATE_DETAIL_ENABLED'];
// Completed, user-authorized first production pilot. The exact receipt binds both
// immutable reports, not merely a claimed success status or a log timestamp.
export const DAILY_PROOF=Object.freeze({planSha:'06eeb3eb66d1b2564a5301bac192578242d428bc3289022794f42d13b6cfcf51',missionId:'20c6739b7362f11fc005ceb144b9e58d4980cac048b63d36469496105b0f251d',receiptSha:'0026b606c12c64151fab0eb16f1a9455a3b3661969ac1011efdcea90597a0a6d',archiveId:'717d1befdb4a4fb5692432042e94fe70c063cff9c500aac1ccb7d9e8bfc80d72',detailId:'7dfb6a8fe27f14a62a692aeba515c7d7ee0947185108782c92cea656789c5729'});
export const FOUR_HOUR_PROOF=Object.freeze({planSha:'95a5785061de89c63f9bd2d6b95d9392e4b94849fe66327559db045af04f482d',missionId:'c191d46d40ae67e0c7ba5f9053755bd16497a8cd550a83c8828853efc90f3b6d',receiptSha:'abadf0a5f3cc2e6955a98746f3008bf8c6c7ba4f08042189dc54527357716b5c',archiveId:'497f1977d63716cd0fb5643b28f9e19cd699e371ad3bf518f8d9d9ea078367f5',detailId:'de4749c91d839bf3ecef40bb4c2093641075ebe1644843c57e79123ae77d0b4e'});
export const NEXT_TIMEFRAMES=Object.freeze(['1h','30m','15m']);
export const BTC_LONG_BARS=Object.freeze({'4h':5280,'1h':21129,'30m':42261,'15m':84525});
export async function verifyCompletedDailyPilot(db,proof=DAILY_PROOF,scope={symbol:'BTCUSDT',segmentIndex:0,bars:877,timeframe:'1d'}){
 const q=await db.query("SELECT status,attempts,report,trim(report_sha) AS sha FROM cj_segment_stream_missions WHERE plan_sha=$1 AND id=$2",[proof.planSha,proof.missionId]);
 need(q.rowCount===1&&q.rows[0].status==='COMPLETED'&&q.rows[0].sha===proof.receiptSha&&sha(q.rows[0].report)===proof.receiptSha,'PRIOR_DAILY_RECEIPT');
 const r=JSON.parse(q.rows[0].report);
 need(r.protocol===VERSION&&r.planSha===proof.planSha&&r.missionId===proof.missionId&&r.status==='MISSION_REPORT_AND_DETAILS_VERIFIED'&&r.archiveId===proof.archiveId&&r.detailArchiveId===proof.detailId&&r.noTrainingExport===true&&r.noTrading===true&&r.noPromotion===true&&r.paidCalls===0,'PRIOR_DAILY_SCOPE');
 const p=await readSegmentArchive(db,r.archiveId);
 need(p.rowCount===1&&sha(p.rows[0].identity)===r.archiveId&&p.rows[0].report_sha===r.archiveReportSha256&&Number(p.rows[0].raw_bytes)>0&&Number(p.rows[0].raw_bytes)<=1048576,'PRIOR_DAILY_PARENT');
 const row=p.rows[0],raw=gunzipSync(row.report_gzip,{maxOutputLength:1048576}),parent=verifyArchive(row,encodeVerifiedReport(JSON.parse(raw),row.identity,{maxBytes:1048576}));
 need(parent.exchange==='BITUNIX'&&parent.symbol===scope.symbol&&parent.timeframe===scope.timeframe&&parent.segmentIndex===scope.segmentIndex&&parent.segment.bars===scope.bars&&parent.noTrainingExport===true&&parent.noTrading===true&&Object.values(parent.simulations).flat().length===39,'PRIOR_DAILY_PARENT_SCOPE');
 const detail=await readIndex(db,parent);
 need(detail&&detail.id===r.detailArchiveId&&detail.reportSha256===r.detailReportSha256,'PRIOR_DAILY_DETAIL');
 const count=await db.query("SELECT count(*)::int AS n FROM cj_segmented_historical_reports WHERE id=$1 OR identity LIKE $2",[r.archiveId,JSON.stringify(['CJ_SEGMENT_STATE_DETAIL_V1',parent.reportSha256]).slice(0,-1)+',%']);
 need(Number(count.rows[0].n)===detail.pages+2,'PRIOR_DAILY_ARCHIVE_COUNT');
 return {status:'PRIOR_DAILY_VERIFIED',receiptSha256:proof.receiptSha,archiveId:r.archiveId,detailArchiveId:r.detailArchiveId,parentReportSha256:r.archiveReportSha256,detailReportSha256:r.detailReportSha256,bars:parent.segment.bars,simulations:39,labels:Object.values(detail.counts).reduce((a,b)=>a+b,0),pages:detail.pages,archiveRows:detail.pages+2,attempts:q.rows[0].attempts,noTrainingExport:true,paidCalls:0};
}
// Re-read the completed long report and every compressed page, with no
// candle queries or writes. A missing or altered predecessor cannot authorize work.
export async function verifyCompletedLongPilot(db,{planSha,missionId,receiptSha,archiveId,detailId,timeframe='4h'},scope={symbol:'BTCUSDT',segmentIndex:0,bars:BTC_LONG_BARS[timeframe]}){
 const q=await db.query("SELECT status,attempts,report,trim(report_sha) AS sha FROM cj_segment_stream_missions WHERE plan_sha=$1 AND id=$2",[planSha,missionId]);
 need(q.rowCount===1&&q.rows[0].status==='COMPLETED'&&hex(q.rows[0].sha)&&sha(q.rows[0].report)===q.rows[0].sha&&(!receiptSha||q.rows[0].sha===receiptSha),'PRIOR_LONG_RECEIPT');
 const r=JSON.parse(q.rows[0].report);
 need(r.protocol===VERSION&&r.planSha===planSha&&r.missionId===missionId&&r.status==='MISSION_REPORT_AND_DETAILS_VERIFIED'&&r.archiveId===archiveId&&hex(r.detailArchiveId)&&(!detailId||r.detailArchiveId===detailId)&&r.noTrainingExport===true&&r.noTrading===true&&r.noPromotion===true&&r.paidCalls===0,'PRIOR_LONG_SCOPE');
 const p=await readSegmentArchive(db,r.archiveId);
 need(p.rowCount===1&&sha(p.rows[0].identity)===r.archiveId&&p.rows[0].report_sha===r.archiveReportSha256&&Number(p.rows[0].raw_bytes)>0&&Number(p.rows[0].raw_bytes)<=1048576,'PRIOR_LONG_PARENT');
 const row=p.rows[0],raw=gunzipSync(row.report_gzip,{maxOutputLength:1048576}),parent=verifyArchive(row,encodeVerifiedReport(JSON.parse(raw),row.identity,{maxBytes:1048576}));
 need(parent.exchange==='BITUNIX'&&parent.symbol===scope.symbol&&parent.timeframe===timeframe&&parent.segmentIndex===scope.segmentIndex&&parent.segment.bars===scope.bars&&parent.noTrainingExport===true&&parent.noTrading===true&&Object.values(parent.simulations).flat().length===39,'PRIOR_LONG_PARENT_SCOPE');
 const detail=await verifyLongIndex(db,parent);
 need(detail&&detail.id===r.detailArchiveId&&detail.reportSha256===r.detailReportSha256,'PRIOR_LONG_DETAIL');
 const pages=Object.values(detail.channels).reduce((n,c)=>n+c.pages,0),labels=Object.values(detail.channels).reduce((n,c)=>n+c.labels,0);
 const count=await db.query("SELECT count(*)::int AS n FROM cj_segmented_historical_reports WHERE id=$1 OR identity LIKE $2",[r.archiveId,JSON.stringify(['CJ_STREAM_STATE_DETAIL_V2',parent.reportSha256]).slice(0,-1)+',%']);
 need(Number(count.rows[0].n)===pages+2,'PRIOR_LONG_ARCHIVE_COUNT');
 return {status:'PRIOR_LONG_VERIFIED',timeframe,receiptSha256:q.rows[0].sha,archiveId:r.archiveId,detailArchiveId:r.detailArchiveId,parentReportSha256:r.archiveReportSha256,detailReportSha256:r.detailReportSha256,bars:parent.segment.bars,simulations:39,labels,pages,archiveRows:pages+2,attempts:q.rows[0].attempts,noTrainingExport:true,paidCalls:0};
}
export function approvedMissionPlan(env=process.env,priorProof=DAILY_PROOF,longProof=FOUR_HOUR_PROOF){
 if(flags.some(k=>env[k]!=='1'))return null;
 const raw=env.CJ_SEGMENT_STREAM_MISSION_PLAN,hash=env.CJ_SEGMENT_STREAM_MISSION_APPROVED_SHA;
 need(typeof raw==='string'&&raw.length<=8192&&hex(hash)&&sha(raw)===hash,'MISSION_APPROVAL_SHA');
 const p=JSON.parse(raw);
 need(p.protocol===VERSION&&Array.isArray(p.jobs)&&p.jobs.length>=1&&p.jobs.length<=3,'MISSION_PLAN_SCOPE');
 const sequential=p.jobs.some(j=>NEXT_TIMEFRAMES.includes(j.timeframe));
 if(sequential)need(p.jobs.length===3&&p.jobs.every((j,i)=>j.timeframe===NEXT_TIMEFRAMES[i]),'MISSION_SEQUENCE_ORDER');
 const jobs=p.jobs.map((j,priority)=>{
  const long=j.timeframe==='4h'||NEXT_TIMEFRAMES.includes(j.timeframe);
  if(long)need((sequential||p.jobs.length===1)&&j.symbol==='BTCUSDT'&&j.segmentIndex===0&&env.CJ_HISTORICAL_SEGMENT_STATE_STREAM_ENABLED==='1'&&j.priorReceiptSha256===(sequential?longProof.receiptSha:priorProof.receiptSha)&&hex(j.expectedArchiveId),'MISSION_LONG_SCOPE');
  need(j.exchange==='BITUNIX'&&FIVE_CRYPTO_SYMBOLS.includes(j.symbol)&&(j.timeframe==='1d'||long)&&j.mode==='frozen'&&Number.isSafeInteger(j.segmentIndex)&&j.segmentIndex>=0&&hex(j.manifestSha256)&&hex(j.baselineReportSha256)&&Object.keys(j).length===(long?9:7),'MISSION_JOB_SCOPE');
  const body=JSON.stringify([VERSION,j.exchange,j.symbol,j.timeframe,j.mode,j.segmentIndex,j.manifestSha256,j.baselineReportSha256,...(long?[j.expectedArchiveId,j.priorReceiptSha256]:[])]);
  return {...j,id:sha(body),priority};
 });
 need(new Set(jobs.map(j=>j.id)).size===jobs.length,'MISSION_DUPLICATE');
 return {hash,jobs,...(sequential?{sequential:true}:{})};
}
export function missionSlot(now,completed=0){
 need(now instanceof Date&&Number.isFinite(now.getTime()),'MISSION_SLOT_DATE');
 return completed===0&&now.getUTCMinutes()===15?new Date(Math.floor(now.getTime()/3600000)*3600000).toISOString():null;
}
export async function initializeMissionQueue(db,plan){
 await db.query("CREATE TABLE IF NOT EXISTS cj_segment_stream_missions(plan_sha char(64) NOT NULL,id char(64) NOT NULL,priority int NOT NULL,status text NOT NULL DEFAULT 'PENDING',attempts int NOT NULL DEFAULT 0,lease_token text,lease_until timestamptz,claimed_slot timestamptz,report text,report_sha char(64),error text,PRIMARY KEY(plan_sha,id),UNIQUE(plan_sha,claimed_slot))");
 for(const j of plan.jobs)await db.query("INSERT INTO cj_segment_stream_missions(plan_sha,id,priority) VALUES($1,$2,$3) ON CONFLICT(plan_sha,id) DO NOTHING",[plan.hash,j.id,j.priority]);
}
export async function claimMission(pool,plan,slot,verifiedNextId=null){
 const db=await pool.connect();
 try{
  await db.query('BEGIN');
  const lock=await db.query('SELECT pg_try_advisory_xact_lock(hashtextextended($1,1)) AS ok',[plan.hash]);
  if(!lock.rows[0]?.ok){await db.query('ROLLBACK');return null;}
  await db.query("UPDATE cj_segment_stream_missions SET status='BLOCKED',error='FINAL_LEASE_EXPIRED',lease_token=NULL,lease_until=NULL WHERE plan_sha=$1 AND status='RUNNING' AND attempts>=3 AND lease_until<=now()",[plan.hash]);
  const held=await db.query("SELECT 1 FROM cj_segment_stream_missions WHERE plan_sha=$1 AND (claimed_slot=$2 OR (status='RUNNING' AND lease_until>now())) LIMIT 1",[plan.hash,slot]);
  if(held.rowCount){await db.query('COMMIT');return null;}
  const token=randomUUID(),q=await db.query("WITH next AS (SELECT id FROM cj_segment_stream_missions WHERE plan_sha=$1 AND attempts<3 AND (status='PENDING' OR (status IN ('RUNNING','RETRY') AND lease_until<=now())) AND (NOT $4::boolean OR (id=$5 AND NOT EXISTS (SELECT 1 FROM cj_segment_stream_missions earlier WHERE earlier.plan_sha=$1 AND earlier.priority<cj_segment_stream_missions.priority AND earlier.status<>'COMPLETED'))) ORDER BY priority FOR UPDATE SKIP LOCKED LIMIT 1) UPDATE cj_segment_stream_missions j SET status='RUNNING',attempts=attempts+1,lease_token=$2,lease_until=now()+interval '15 minutes',claimed_slot=$3 FROM next WHERE j.plan_sha=$1 AND j.id=next.id RETURNING trim(j.id) AS id,j.attempts",[plan.hash,token,slot,plan.sequential===true,verifiedNextId]);
  await db.query('COMMIT');
  if(!q.rowCount)return null;
  const j=plan.jobs.find(x=>x.id===q.rows[0].id);need(j,'MISSION_UNKNOWN_ID');return {...j,token,attempts:q.rows[0].attempts};
 }catch(e){try{await db.query('ROLLBACK')}catch{}throw e;}finally{db.release();}
}
async function readPublishedBaseline(){
 return JSON.parse((await readFile(new URL('../../HISTORICAL_LIBRARY_FINAL_AUDIT_2026-11-27.md',import.meta.url),'utf8')).split('\x60\x60\x60json\n')[1].split('\n\x60\x60\x60')[0]);
}
export async function archivedPrecision(db,j){
 const published=await readPublishedBaseline();
 const p=published.pairs.find(x=>x.symbol===j.symbol&&x.timeframe===j.timeframe);
 need(published.status==='PASS'&&p?.reportSha256===j.baselineReportSha256,'MISSION_PRECISION_BASELINE');
 const t=historicalTargetFor(j.symbol,j.timeframe),q=await db.query("SELECT report_gzip,raw_bytes,trim(report_sha256) AS sha,trim(source_sequence_sha256) AS source_sha FROM cj_multiyear_replay_reports WHERE symbol=$1 AND timeframe=$2 AND period_start_ms=$3 AND period_end_ms=$4 AND engine_version=$5",[j.symbol,j.timeframe,t.startMs,t.endMs,BASE]);
 need(q.rowCount===1,'MISSION_PRECISION_ARCHIVE');
 const r=q.rows[0],raw=gunzipSync(r.report_gzip,{maxOutputLength:16*1024*1024});
 need(raw.length===Number(r.raw_bytes)&&sha(raw)===r.sha&&r.sha===p.reportSha256&&r.source_sha===p.sourceSequenceSha256,'MISSION_PRECISION_SHA');
 const report=JSON.parse(raw);
 need(report.sourceSequenceSha256===r.source_sha&&Number.isFinite(report.priceStep)&&report.priceStep>0,'MISSION_PRECISION_VALUE');
 return {priceStep:report.priceStep,priceStepSource:'ARCHIVED_BITUNIX_RESEARCH_STEP:'+r.sha};
}
export async function executeMission(pool,j,env,manifest=null){
 const m=manifest??await buildAuditedSegmentManifest(pool,{exchange:j.exchange,symbol:j.symbol,timeframe:j.timeframe,env});
 if(m.status!=='AUDITED_SEGMENT_MANIFEST_VERIFIED')return m;
 need(m.manifestSha256===j.manifestSha256,'MISSION_MANIFEST_CHANGED');
 const s=m.segments[j.segmentIndex];
 const expanded=j.detailRoute!==undefined;
 const long=expanded?j.detailRoute==='LONG_V2':j.timeframe==='4h'||NEXT_TIMEFRAMES.includes(j.timeframe);
 if(expanded)need(j.exchange==='BITUNIX'&&FIVE_CRYPTO_SYMBOLS.includes(j.symbol)&&j.symbol!=='BTCUSDT'&&['LONG_V2','SHORT_V1'].includes(j.detailRoute)&&j.bars===s?.bars&&hex(j.expectedArchiveId),'MISSION_EXPANSION_SCOPE');
 need(s&&(long?(expanded||s.bars===BTC_LONG_BARS[j.timeframe])&&s.bars>DETAIL_LIMIT&&s.bars<=LONG_LIMIT:s.bars<=DETAIL_LIMIT&&s.bars>PROTOCOL.warmupBars+30),'MISSION_PILOT_SIZE');
 const price=await archivedPrecision(pool,j),opts={segmentIndex:j.segmentIndex,mode:j.mode,...price,env};
 const id=streamArchiveIdentity(m,opts).id;
 if(long||expanded)need(id===j.expectedArchiveId,'MISSION_LONG_ARCHIVE_CHANGED');
 const scope={symbol:j.symbol,timeframe:j.timeframe,bars:s.bars};
 const r=await observePhase('SEGMENT_PARENT_ARCHIVE',()=>archiveVerifiedStreamManifest(pool,m,opts),scope);
 if(!['STREAM_REPORT_ARCHIVED_VERIFIED','STREAM_REPORT_ALREADY_ARCHIVED_VERIFIED'].includes(r.status))return r;
 need(r.id===id&&hex(r.reportSha256)&&r.noTrainingExport===true,'MISSION_ARCHIVE_RECEIPT');
 // Parent commit survives a detail failure. Retry verifies the cached parent
 // before writing details, without repeating frozen simulations.
 const detail=await observePhase('SEGMENT_DETAIL_ARCHIVE',()=> (long?archiveVerifiedLongStateDetails:archiveVerifiedStateDetails)(pool,m,opts),scope);
 if(!(long?['STREAM_DETAIL_ARCHIVED_VERIFIED','STREAM_DETAIL_ALREADY_VERIFIED']:['STATE_DETAIL_ARCHIVED_VERIFIED','STATE_DETAIL_ALREADY_VERIFIED']).includes(detail.status))return {status:detail.status,parentArchiveId:r.id,parentReportSha256:r.reportSha256};
 const expectedDetailId=sha(JSON.stringify([long?'CJ_STREAM_STATE_DETAIL_V2':'CJ_SEGMENT_STATE_DETAIL_V1',r.reportSha256,'INDEX',null,null]));
 need(detail.id===expectedDetailId&&hex(detail.reportSha256)&&detail.noTrainingExport===true,'MISSION_DETAIL_RECEIPT');
 return {status:'MISSION_REPORT_AND_DETAILS_VERIFIED',id:r.id,reportSha256:r.reportSha256,detailId:detail.id,detailReportSha256:detail.reportSha256,noTrainingExport:true};
}
export async function finishMission(db,plan,j,result){
 const ok=result.status==='MISSION_REPORT_AND_DETAILS_VERIFIED';
 const report=JSON.stringify({protocol:VERSION,planSha:plan.hash,missionId:j.id,status:result.status,archiveId:ok?result.id:null,archiveReportSha256:ok?result.reportSha256:null,detailArchiveId:ok?result.detailId:null,detailReportSha256:ok?result.detailReportSha256:null,noTrainingExport:true,noPromotion:true,noTrading:true,paidCalls:0});
 if(ok)need(hex(result.id)&&hex(result.reportSha256)&&hex(result.detailId)&&hex(result.detailReportSha256)&&result.detailId===sha(JSON.stringify([(j.detailRoute!==undefined?j.detailRoute==='LONG_V2':j.timeframe==='4h'||NEXT_TIMEFRAMES.includes(j.timeframe))?'CJ_STREAM_STATE_DETAIL_V2':'CJ_SEGMENT_STATE_DETAIL_V1',result.reportSha256,'INDEX',null,null]))&&result.noTrainingExport===true,'MISSION_BAD_RECEIPT');
 const next=ok?'COMPLETED':j.attempts>=3?'BLOCKED':'RETRY';
 const q=await db.query("UPDATE cj_segment_stream_missions SET status=$4,report=$5,report_sha=$6,error=$7,lease_token=NULL,lease_until=CASE WHEN $4='RETRY' THEN now()+interval '1 hour' ELSE NULL END WHERE plan_sha=$1 AND id=$2 AND lease_token=$3 AND status='RUNNING' RETURNING id",[plan.hash,j.id,j.token,next,report,sha(report),ok?null:result.status]);
 need(q.rowCount===1,'MISSION_LEASE_LOST');
 return {status:next,missionId:j.id,archiveId:ok?result.id:null,detailArchiveId:ok?result.detailId:null,receiptSha256:sha(report),paidCalls:0,noTrading:true,noTrainingExport:true};
}
// Only transition following a real no-due-work tick on the exact completed 4h
// plan. Do not run the new plan in this same slot. Restart safely rechecks 4h.
export async function handoffAfterFourHour(pool,plan,env,priorProof=DAILY_PROOF,longProof=FOUR_HOUR_PROOF){
 if(plan.hash!==longProof.planSha||plan.jobs.length!==1||plan.jobs[0].timeframe!=='4h'||plan.jobs[0].id!==longProof.missionId||!env.CJ_SEGMENT_STREAM_NEXT_PLAN)return null;
 const candidate={...env,CJ_SEGMENT_STREAM_MISSION_PLAN:env.CJ_SEGMENT_STREAM_NEXT_PLAN,CJ_SEGMENT_STREAM_MISSION_APPROVED_SHA:env.CJ_SEGMENT_STREAM_NEXT_APPROVED_SHA};
 const next=approvedMissionPlan(candidate,priorProof,longProof);
 need(next?.sequential===true,'MISSION_HANDOFF_SCOPE');
 const prior=await verifyCompletedLongPilot(pool,longProof);
 env.CJ_SEGMENT_STREAM_MISSION_PLAN=candidate.CJ_SEGMENT_STREAM_MISSION_PLAN;
 env.CJ_SEGMENT_STREAM_MISSION_APPROVED_SHA=candidate.CJ_SEGMENT_STREAM_MISSION_APPROVED_SHA;
 delete env.CJ_SEGMENT_STREAM_NEXT_PLAN;delete env.CJ_SEGMENT_STREAM_NEXT_APPROVED_SHA;
 return {handoffStatus:'NEXT_SEQUENCE_ACTIVATED',nextPlanSha256:next.hash,prior,timeframes:next.jobs.map(j=>j.timeframe)};
}
export async function runSegmentMissionTick(pool,now,{env=process.env,completed=0,priorProof=DAILY_PROOF,longProof=FOUR_HOUR_PROOF}={}){
 const slot=missionSlot(now,completed);
 if(!slot)return {status:'MISSION_NOT_IDLE_SLOT',paidCalls:0};
 const plan=approvedMissionPlan(env,priorProof,longProof);
 if(!plan)return {status:'MISSION_DISABLED',paidCalls:0};
 const gate=await completeAuditGate(pool);
 if(!gate.complete)return {status:'MISSION_AWAITING_COMPLETE_AUDIT',verifiedUnits:gate.verifiedUnits,targetUnits:gate.targetUnits,paidCalls:0};
 if(process.memoryUsage().rss>=220*1048576)return {status:'MISSION_PAUSED_MEMORY',paidCalls:0};
 const q=await pool.query('SELECT pg_database_size(current_database())::bigint AS bytes');
 if(storageState(Number(q.rows[0]?.bytes),storageBudget(env)).warning)return {status:'MISSION_PAUSED_STORAGE',paidCalls:0};
 let verifiedNextId=null;
 if(plan.sequential){
  // All preceding stages must remain verifiable; never advance past a failed stage.
  const existing=await pool.query("SELECT trim(id) AS id,status FROM cj_segment_stream_missions WHERE plan_sha=$1 ORDER BY priority",[plan.hash]);
  const states=new Map(existing.rows.map(r=>[r.id,r.status]));
  if(plan.jobs.every(j=>states.get(j.id)==='COMPLETED'))return {status:'MISSION_NO_DUE_WORK',paidCalls:0};
  if(plan.jobs.some(j=>states.get(j.id)==='BLOCKED'))return {status:'MISSION_SEQUENCE_BLOCKED',paidCalls:0};
  await verifyCompletedLongPilot(pool,longProof);
  for(const j of plan.jobs){
   if(states.get(j.id)!=='COMPLETED'){verifiedNextId=j.id;break;}
   await verifyCompletedLongPilot(pool,{planSha:plan.hash,missionId:j.id,archiveId:j.expectedArchiveId,timeframe:j.timeframe});
  }
 }else if(plan.jobs.some(j=>j.timeframe==='4h'))await verifyCompletedDailyPilot(pool,priorProof);
 await initializeMissionQueue(pool,plan);
 const job=await claimMission(pool,plan,slot,verifiedNextId);
 if(!job){
  let handoff=null;
  try{handoff=await handoffAfterFourHour(pool,plan,env,priorProof,longProof);}
  catch(e){handoff={handoffStatus:'NEXT_SEQUENCE_BLOCKED',code:/^[A-Z0-9_]+$/.test(e.message)?e.message:'MISSION_HANDOFF_FAILED'};}
  return {status:'MISSION_NO_DUE_WORK',paidCalls:0,...handoff};
 }
 let result;try{result=await executeMission(pool,job,env);}catch(e){result={status:/^[A-Z0-9_]+$/.test(e.message)?e.message:'MISSION_EXECUTION_BLOCKED'};}
 return finishMission(pool,plan,job,result);
}

// Read-only proposal, not an approval and not a scheduling entry point.
// Default to one BTC Daily segment. The caller must explicitly approve exact
// plan bytes after reviewing the returned provenance and limitations.
export async function prepareSegmentMissionPlan(db,{symbol='BTCUSDT',segmentIndex=0,env=process.env}={}){
 need(FIVE_CRYPTO_SYMBOLS.includes(symbol)&&Number.isSafeInteger(segmentIndex)&&segmentIndex>=0,'MISSION_PREFLIGHT_SCOPE');
 const m=await buildAuditedSegmentManifest(db,{exchange:'BITUNIX',symbol,timeframe:'1d',env});
 if(m.status!=='AUDITED_SEGMENT_MANIFEST_VERIFIED')return m;
 const s=m.segments[segmentIndex];need(s&&s.bars<=DETAIL_LIMIT&&s.bars>PROTOCOL.warmupBars+30,'MISSION_PILOT_SIZE');
 const published=await readPublishedBaseline(),p=published.pairs.find(x=>x.symbol===symbol&&x.timeframe==='1d');
 need(published.status==='PASS'&&hex(p?.reportSha256),'MISSION_PRECISION_BASELINE');
 const j={exchange:'BITUNIX',symbol,timeframe:'1d',mode:'frozen',segmentIndex,manifestSha256:m.manifestSha256,baselineReportSha256:p.reportSha256};
 const precision=await archivedPrecision(db,j);
 const plan=JSON.stringify({protocol:VERSION,jobs:[j]});
 return {status:'MISSION_PLAN_PREPARED_NOT_APPROVED',plan,planSha256:sha(plan),archiveId:streamArchiveIdentity(m,{...j,...precision}).id,market:{exchange:j.exchange,symbol,timeframe:j.timeframe},segment:s,precision,precisionPolicy:'ARCHIVED_RESEARCH_STEP_NOT_HISTORICAL_NATIVE_TICK',scope:'RETROSPECTIVE_DESCRIPTIVE_ONLY',requiredArtifacts:['FROZEN_REPORT','STATE_DETAIL_INDEX'],requiresHumanApproval:true,noTrading:true,noTrainingExport:true,paidCalls:0};
}
