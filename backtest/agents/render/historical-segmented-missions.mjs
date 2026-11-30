/* Explicitly approved Daily Bitunix pilot, one mission per idle UTC hour.
 * Reuses the audit gate, frozen evaluator and persistent segment archive.
 * No hypothesis generation, no holdout export, no model calls.
 * Existing queue/lease pattern; separate namespace to protect old experiments. */
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {FIVE_CRYPTO_SYMBOLS} from './five-by-five.mjs';
import {historicalTargetFor} from './historical-period.mjs';
import {buildAuditedSegmentManifest,completeAuditGate} from './historical-segmented-input.mjs';
import {archiveVerifiedStreamManifest,streamArchiveIdentity} from './historical-segmented-stream-archive.mjs';
import {archiveVerifiedStateDetails,MAX_BARS as DETAIL_LIMIT} from './historical-segmented-state-archive.mjs';
import {PROTOCOL} from './prospective-validation.mjs';
import {storageBudget,storageState} from './storage-policy.mjs';
export const VERSION='CJ_SEGMENT_STREAM_MISSION_PILOT_V2';
const sha=x=>createHash('sha256').update(x).digest('hex'),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),need=(v,m)=>{if(!v)throw Error(m)};
const BASE='CJ_FIVE_INDICATOR_TWO_YEAR_REPLAY_V1_20261124';
const flags=['CJ_SEGMENT_STREAM_MISSIONS_ENABLED','CJ_HISTORICAL_SEGMENT_STREAM_ARCHIVE_ENABLED','CJ_HISTORICAL_SEGMENT_STREAM_ENABLED','CJ_HISTORICAL_SEGMENTED_INPUT_ENABLED','CJ_HISTORICAL_SEGMENT_FROZEN_ENABLED','CJ_HISTORICAL_SEGMENT_STATE_DETAIL_ENABLED'];
export function approvedMissionPlan(env=process.env){
 if(flags.some(k=>env[k]!=='1'))return null;
 const raw=env.CJ_SEGMENT_STREAM_MISSION_PLAN,hash=env.CJ_SEGMENT_STREAM_MISSION_APPROVED_SHA;
 need(typeof raw==='string'&&raw.length<=8192&&hex(hash)&&sha(raw)===hash,'MISSION_APPROVAL_SHA');
 const p=JSON.parse(raw);
 need(p.protocol===VERSION&&Array.isArray(p.jobs)&&p.jobs.length>=1&&p.jobs.length<=3,'MISSION_PLAN_SCOPE');
 const jobs=p.jobs.map((j,priority)=>{
  need(j.exchange==='BITUNIX'&&FIVE_CRYPTO_SYMBOLS.includes(j.symbol)&&j.timeframe==='1d'&&j.mode==='frozen'&&Number.isSafeInteger(j.segmentIndex)&&j.segmentIndex>=0&&hex(j.manifestSha256)&&hex(j.baselineReportSha256)&&Object.keys(j).length===7,'MISSION_JOB_SCOPE');
  const body=JSON.stringify([VERSION,j.exchange,j.symbol,j.timeframe,j.mode,j.segmentIndex,j.manifestSha256,j.baselineReportSha256]);
  return {...j,id:sha(body),priority};
 });
 need(new Set(jobs.map(j=>j.id)).size===jobs.length,'MISSION_DUPLICATE');
 return {hash,jobs};
}
export function missionSlot(now,completed=0){
 need(now instanceof Date&&Number.isFinite(now.getTime()),'MISSION_SLOT_DATE');
 return completed===0&&now.getUTCMinutes()===15?new Date(Math.floor(now.getTime()/3600000)*3600000).toISOString():null;
}
export async function initializeMissionQueue(db,plan){
 await db.query("CREATE TABLE IF NOT EXISTS cj_segment_stream_missions(plan_sha char(64) NOT NULL,id char(64) NOT NULL,priority int NOT NULL,status text NOT NULL DEFAULT 'PENDING',attempts int NOT NULL DEFAULT 0,lease_token text,lease_until timestamptz,claimed_slot timestamptz,report text,report_sha char(64),error text,PRIMARY KEY(plan_sha,id),UNIQUE(plan_sha,claimed_slot))");
 for(const j of plan.jobs)await db.query("INSERT INTO cj_segment_stream_missions(plan_sha,id,priority) VALUES($1,$2,$3) ON CONFLICT(plan_sha,id) DO NOTHING",[plan.hash,j.id,j.priority]);
}
export async function claimMission(pool,plan,slot){
 const db=await pool.connect();
 try{
  await db.query('BEGIN');
  const lock=await db.query('SELECT pg_try_advisory_xact_lock(hashtextextended($1,1)) AS ok',[plan.hash]);
  if(!lock.rows[0]?.ok){await db.query('ROLLBACK');return null;}
  await db.query("UPDATE cj_segment_stream_missions SET status='BLOCKED',error='FINAL_LEASE_EXPIRED',lease_token=NULL,lease_until=NULL WHERE plan_sha=$1 AND status='RUNNING' AND attempts>=3 AND lease_until<=now()",[plan.hash]);
  const held=await db.query("SELECT 1 FROM cj_segment_stream_missions WHERE plan_sha=$1 AND (claimed_slot=$2 OR (status='RUNNING' AND lease_until>now())) LIMIT 1",[plan.hash,slot]);
  if(held.rowCount){await db.query('COMMIT');return null;}
  const token=randomUUID(),q=await db.query("WITH next AS (SELECT id FROM cj_segment_stream_missions WHERE plan_sha=$1 AND attempts<3 AND (status='PENDING' OR (status IN ('RUNNING','RETRY') AND lease_until<=now())) ORDER BY priority FOR UPDATE SKIP LOCKED LIMIT 1) UPDATE cj_segment_stream_missions j SET status='RUNNING',attempts=attempts+1,lease_token=$2,lease_until=now()+interval '15 minutes',claimed_slot=$3 FROM next WHERE j.plan_sha=$1 AND j.id=next.id RETURNING trim(j.id) AS id,j.attempts",[plan.hash,token,slot]);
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
export async function executeMission(pool,j,env){
 const m=await buildAuditedSegmentManifest(pool,{exchange:j.exchange,symbol:j.symbol,timeframe:j.timeframe,env});
 if(m.status!=='AUDITED_SEGMENT_MANIFEST_VERIFIED')return m;
 need(m.manifestSha256===j.manifestSha256,'MISSION_MANIFEST_CHANGED');
 const s=m.segments[j.segmentIndex];
 need(s&&s.bars<=DETAIL_LIMIT&&s.bars>PROTOCOL.warmupBars+30,'MISSION_PILOT_SIZE');
 const price=await archivedPrecision(pool,j),opts={segmentIndex:j.segmentIndex,mode:j.mode,...price,env};
 const id=streamArchiveIdentity(m,opts).id;
 const r=await archiveVerifiedStreamManifest(pool,m,opts);
 if(!['STREAM_REPORT_ARCHIVED_VERIFIED','STREAM_REPORT_ALREADY_ARCHIVED_VERIFIED'].includes(r.status))return r;
 need(r.id===id&&hex(r.reportSha256)&&r.noTrainingExport===true,'MISSION_ARCHIVE_RECEIPT');
 // Parent commit survives a detail failure. Retry verifies the cached parent
 // before writing details, without repeating frozen simulations.
 const detail=await archiveVerifiedStateDetails(pool,m,opts);
 if(!['STATE_DETAIL_ARCHIVED_VERIFIED','STATE_DETAIL_ALREADY_VERIFIED'].includes(detail.status))return {status:detail.status,parentArchiveId:r.id,parentReportSha256:r.reportSha256};
 const expectedDetailId=sha(JSON.stringify(['CJ_SEGMENT_STATE_DETAIL_V1',r.reportSha256,'INDEX',null,null]));
 need(detail.id===expectedDetailId&&hex(detail.reportSha256)&&detail.noTrainingExport===true,'MISSION_DETAIL_RECEIPT');
 return {status:'MISSION_REPORT_AND_DETAILS_VERIFIED',id:r.id,reportSha256:r.reportSha256,detailId:detail.id,detailReportSha256:detail.reportSha256,noTrainingExport:true};
}
export async function finishMission(db,plan,j,result){
 const ok=result.status==='MISSION_REPORT_AND_DETAILS_VERIFIED';
 const report=JSON.stringify({protocol:VERSION,planSha:plan.hash,missionId:j.id,status:result.status,archiveId:ok?result.id:null,archiveReportSha256:ok?result.reportSha256:null,detailArchiveId:ok?result.detailId:null,detailReportSha256:ok?result.detailReportSha256:null,noTrainingExport:true,noPromotion:true,noTrading:true,paidCalls:0});
 if(ok)need(hex(result.id)&&hex(result.reportSha256)&&hex(result.detailId)&&hex(result.detailReportSha256)&&result.detailId===sha(JSON.stringify(['CJ_SEGMENT_STATE_DETAIL_V1',result.reportSha256,'INDEX',null,null]))&&result.noTrainingExport===true,'MISSION_BAD_RECEIPT');
 const next=ok?'COMPLETED':j.attempts>=3?'BLOCKED':'RETRY';
 const q=await db.query("UPDATE cj_segment_stream_missions SET status=$4,report=$5,report_sha=$6,error=$7,lease_token=NULL,lease_until=CASE WHEN $4='RETRY' THEN now()+interval '1 hour' ELSE NULL END WHERE plan_sha=$1 AND id=$2 AND lease_token=$3 AND status='RUNNING' RETURNING id",[plan.hash,j.id,j.token,next,report,sha(report),ok?null:result.status]);
 need(q.rowCount===1,'MISSION_LEASE_LOST');
 return {status:next,missionId:j.id,archiveId:ok?result.id:null,detailArchiveId:ok?result.detailId:null,receiptSha256:sha(report),paidCalls:0,noTrading:true,noTrainingExport:true};
}
export async function runSegmentMissionTick(pool,now,{env=process.env,completed=0}={}){
 const slot=missionSlot(now,completed);
 if(!slot)return {status:'MISSION_NOT_IDLE_SLOT',paidCalls:0};
 const plan=approvedMissionPlan(env);
 if(!plan)return {status:'MISSION_DISABLED',paidCalls:0};
 const gate=await completeAuditGate(pool);
 if(!gate.complete)return {status:'MISSION_AWAITING_COMPLETE_AUDIT',verifiedUnits:gate.verifiedUnits,targetUnits:gate.targetUnits,paidCalls:0};
 if(process.memoryUsage().rss>=220*1048576)return {status:'MISSION_PAUSED_MEMORY',paidCalls:0};
 const q=await pool.query('SELECT pg_database_size(current_database())::bigint AS bytes');
 if(storageState(Number(q.rows[0]?.bytes),storageBudget(env)).warning)return {status:'MISSION_PAUSED_STORAGE',paidCalls:0};
 await initializeMissionQueue(pool,plan);
 const job=await claimMission(pool,plan,slot);
 if(!job)return {status:'MISSION_NO_DUE_WORK',paidCalls:0};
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
