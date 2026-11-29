/* 6.6.3 B: explicitly approved, one-shot collection or adaptive training dispatch.
 * Default locked. No deterministic fallback, no paid dispatch, no retries.
 * Existing scheduled workers retain their cadence and integrity guards. */
import {createHash} from 'node:crypto';
import {dailyParent} from './level6-foreman-ai.mjs';
import {verifyObservation,verifyAi,simulateAdmission,VERSION as SHADOW_VERSION,POLICY as SHADOW_POLICY} from './level6-foreman-dispatch-shadow.mjs';
import {resourceSample,resourcePressure} from './level6-foreman.mjs';
import {storageState} from './storage-policy.mjs';
import {runExpansionBatch,VERSION as EXPANSION_PROTOCOL} from './level6-expansion-worker.mjs';
import {runBinanceBatch,PROTOCOL as BINANCE_PROTOCOL} from './binance-library.mjs';
import {runAdaptiveResearch,DISPATCH_TIMEFRAMES,VERSION as ADAPTIVE_VERSION} from './adaptive-research.mjs';
export const VERSION='CJ_L6_FOREMAN_DISPATCH_V2';
const sha=x=>createHash('sha256').update(x).digest('hex'),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const need=(v,m)=>{if(!v)throw Error(m)},same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const TASKS=Object.freeze({
 bitunix_expansion:{flag:'CJ_L6_EXPANSION_ENABLED',table:'cj_l6_expansion_windows',protocol:EXPANSION_PROTOCOL,worker:runExpansionBatch,resultStatus:'EXPANSION_BATCH_COMPLETE',items:'samples'},
 adaptive_research:{flag:'CJ_ADAPTIVE_RESEARCH_ENABLED',worker:runAdaptiveResearch,resultStatus:'COMPLETED'},
 binance_collection:{flag:'CJ_BINANCE_ARCHIVES_ENABLED',table:'cj_binance_um_archive_queue',protocol:BINANCE_PROTOCOL,worker:runBinanceBatch,resultStatus:'BINANCE_BATCH_COMPLETE',items:'results'}
});
export function configuration(env=process.env){
 if(env.CJ_L6_FOREMAN_DISPATCH_ENABLED!=='1')return {status:'DISPATCH_LOCKED'};
 if(!hex(env.CJ_L6_FOREMAN_APPROVED_AI_SHA))return {status:'DISPATCH_EXPLICIT_PLAN_APPROVAL_REQUIRED'};
 if(env.CJ_L6_FOREMAN_AI_ENABLED!=='1'||env.CJ_L6_FOREMAN_OBSERVE_ENABLED!=='1'||env.CJ_L6_FOREMAN_DISPATCH_SHADOW_ENABLED!=='1')return {status:'DISPATCH_DEPENDENCY_DISABLED'};
 return {status:'READY',approvedSha:env.CJ_L6_FOREMAN_APPROVED_AI_SHA};
}
export function verifyShadow(row,obsRow,obs,ai,now){
 need(row&&hex(row.sha)&&sha(row.report)===row.sha,'DISPATCH_SHADOW_SHA');
 const s=JSON.parse(row.report),created=new Date(row.created_at).getTime();
 need(Number.isFinite(created)&&now>=created&&now-created<=SHADOW_POLICY.maxObservationAgeMs&&created>=obs.sample.sampleMs,'DISPATCH_SHADOW_STALE');
 need(s.version===SHADOW_VERSION&&s.id===sha(JSON.stringify([SHADOW_VERSION,obsRow.sha,ai.sha]))&&s.observationSha256===obsRow.sha&&s.aiReportSha256===ai.sha&&same(s.policy,SHADOW_POLICY)&&s.mode==='VERIFIED_AI_PLAN_SHADOW','DISPATCH_SHADOW_SCOPE');
 const expected=simulateAdmission(obs,ai,{rssBytes:s.liveRssBytes,storageWarning:s.liveStorageWarning});
 for(const [k,v] of Object.entries(expected))need(same(s[k],v),'DISPATCH_SHADOW_REPLAY');
 return s;
}
export function admit({obs,ai,shadow,live,storage,env=process.env}){
 const cfg=configuration(env);if(cfg.status!=='READY')return cfg;
 if(ai?.sha!==cfg.approvedSha)return {status:'DISPATCH_PLAN_NOT_APPROVED'};
 if(shadow?.mode!=='VERIFIED_AI_PLAN_SHADOW'||shadow.aiReportSha256!==ai.sha||!shadow.selected)return {status:'DISPATCH_AWAITING_AI_SHADOW'};
 const task=shadow.selected.task;
 if(env.CJ_L6_FOREMAN_RENEWAL_APPROVED==='1'&&task!==ai.plan.plan[0]?.task)return {status:'DISPATCH_RENEWAL_PRIORITY_NOT_READY',task};
 if(!Object.hasOwn(TASKS,task))return {status:'DISPATCH_TASK_NOT_IN_PILOT',task};
 if(env[TASKS[task].flag]!=='1')return {status:'DISPATCH_WORKER_DISABLED',task};
 if(live.status!=='NORMAL'||storage.warning||obs.pressure.status!=='NORMAL'||obs.storage.warning||live.rssBytes>=SHADOW_POLICY.maxRssBytes)return {status:'DISPATCH_RESOURCE_GUARD'};
 const current=simulateAdmission(obs,ai,{rssBytes:live.rssBytes,storageWarning:storage.warning});
 if(!same(current.selected,shadow.selected))return {status:'DISPATCH_ADMISSION_CHANGED'};
 return {status:'ADMITTED',task,bounds:task==='adaptive_research'?{dispatchOnly:true,maxCases:1}:{limit:1,elapsedBudgetMs:45000}};
}
export function summarizeWorker(task,result){
 const spec=TASKS[task];need(spec,'DISPATCH_UNKNOWN_TASK');
 if(result?.status!==spec.resultStatus)return {status:'WORKER_DEFERRED',workerStatus:String(result?.status??'UNKNOWN').slice(0,80),verifiedUnits:0};
 if(task==='adaptive_research'){
  need(hex(result.jobId)&&hex(result.reportSha256)&&result.source==='Bitunix'&&DISPATCH_TIMEFRAMES.includes(result.timeframe)&&result.noTrading===true&&['HUMAN_REVIEW_ONLY','RETAIN_ORIGINAL_AND_ARCHIVE_COUNTEREVIDENCE'].includes(result.decision),'DISPATCH_ADAPTIVE_RESULT');
  return {status:'VERIFIED_ONE_UNIT',workerStatus:result.status,verifiedUnits:1,jobId:result.jobId,reportSha256:result.reportSha256,symbol:result.symbol,timeframe:result.timeframe,channel:result.channel,decision:result.decision,delta:result.delta};
 }
 const items=result[spec.items];need(Array.isArray(items)&&items.length<=1,'DISPATCH_WORKER_LIMIT');
 if(items.length===0)return {status:'NO_WORK_CLAIMED',workerStatus:result.status,verifiedUnits:0};
 const x=items[0],verified=x.status==='VERIFIED';
 return {status:verified?'VERIFIED_ONE_UNIT':'WORKER_UNIT_NOT_VERIFIED',workerStatus:result.status,verifiedUnits:verified?1:0,bars:Number.isSafeInteger(x.bars)?x.bars:null,sourceSha256:verified?(x.sourceSha256??x.sha??null):null};
}
export async function verifyAdaptiveOutcome(db,outcome){
   const a=await db.query("SELECT report,trim(report_sha256) AS sha FROM cj_adaptive_research WHERE id=$1 AND status='COMPLETED'",[outcome.jobId]);
   need(a.rowCount===1&&a.rows[0].sha===outcome.reportSha256&&sha(a.rows[0].report)===a.rows[0].sha,'DISPATCH_ADAPTIVE_READBACK');
   const x=JSON.parse(a.rows[0].report);
   need(x.protocol===ADAPTIVE_VERSION&&x.source==='Bitunix'&&x.symbol===outcome.symbol&&x.timeframe===outcome.timeframe&&x.channel===outcome.channel&&x.decision===outcome.decision&&same(x.delta,outcome.delta)&&x.holdoutUsed===false&&x.noPromotion===true&&x.noTrading===true,'DISPATCH_ADAPTIVE_POLICY');
   return {...outcome,holdoutUsed:false,noPromotion:true,noTrading:true};
}
export async function runApprovedDispatch(db,{env=process.env,now=Date.now(),sample=resourceSample,workers={}}={}){
 const cfg=configuration(env);if(cfg.status!=='READY')return {...cfg,executedTasks:0,paidCalls:0};
 const a=await db.query("SELECT packet,result,trim(packet_sha256) AS packet_sha,trim(result_sha256) AS result_sha,trim(parent_id) AS parent_id,created_at FROM cj_llm_research_attempts WHERE channel='foreman' AND status='FOREMAN_RECOMMENDATION_ONLY' AND parent_id=$1 AND result_sha256=$2",[dailyParent(now),cfg.approvedSha]);
 if(a.rowCount!==1)return {status:'DISPATCH_AWAITING_APPROVED_CURRENT_AI_PLAN',executedTasks:0,paidCalls:0};
 const packet=JSON.parse(a.rows[0].packet),src=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_l6_foreman_observations WHERE report_sha256=$1',[packet.observationSha256]);
 need(src.rowCount===1,'DISPATCH_AI_OBSERVATION_MISSING');const ai=verifyAi(a.rows[0],src.rows[0],now);
 const q=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_l6_foreman_observations ORDER BY slot DESC LIMIT 1');
 if(!q.rowCount)return {status:'DISPATCH_AWAITING_OBSERVATION',executedTasks:0,paidCalls:0};
 const obsRow=q.rows[0],obs=verifyObservation(obsRow,now),sid=sha(JSON.stringify([SHADOW_VERSION,obsRow.sha,ai.sha]));
 const sh=await db.query('SELECT report,trim(report_sha256) AS sha,created_at FROM cj_l6_foreman_dispatch_shadows WHERE id=$1',[sid]);
 if(sh.rowCount!==1)return {status:'DISPATCH_AWAITING_AI_SHADOW',executedTasks:0,paidCalls:0};
 const shadow=verifyShadow(sh.rows[0],obsRow,obs,ai,now);
 const cap=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes'),storage=storageState(Number(cap.rows[0]?.bytes));
 const current=await sample(),live={...resourcePressure(current,obs.sample),rssBytes:current.rssBytes};
 const admission=admit({obs,ai,shadow,live,storage,env});
 if(admission.status!=='ADMITTED')return {...admission,executedTasks:0,paidCalls:0};
 const task=admission.task,spec=TASKS[task];
 // Fixed allowlist only; require live queue eligibility before reserving.
 const ready=task==='adaptive_research'?await db.query("SELECT 1 FROM cj_adaptive_research WHERE source='Bitunix' AND timeframe=ANY($1::text[]) AND attempts<3 AND (status='PENDING' OR (status IN ('RUNNING','RETRY') AND lease_until<=now())) LIMIT 1",[DISPATCH_TIMEFRAMES]):await db.query("SELECT 1 FROM "+spec.table+" WHERE protocol=$1 AND attempts<5 AND (status='PENDING' OR (status IN ('RUNNING','RETRY') AND lease_until<=now())) LIMIT 1",[spec.protocol]);
 if(!ready.rowCount)return {status:'DISPATCH_NO_LIVE_WORK',task,executedTasks:0,paidCalls:0};
 await db.query("CREATE TABLE IF NOT EXISTS cj_l6_foreman_dispatches (ai_sha256 char(64) PRIMARY KEY,utc_day date UNIQUE NOT NULL,manifest text NOT NULL,manifest_sha256 char(64) NOT NULL,status text NOT NULL,report text,report_sha256 char(64),created_at timestamptz NOT NULL DEFAULT now(),finished_at timestamptz)");
 const manifest={version:VERSION,aiSha256:ai.sha,observationSha256:obsRow.sha,shadowSha256:sh.rows[0].sha,task,bounds:admission.bounds,utcDay:new Date(now).toISOString().slice(0,10),live,storage,noPaidCalls:true,noScheduleChanges:true,noPromotion:true,noTrading:true};
 const body=JSON.stringify(manifest),digest=sha(body);
 // Atomic one-shot claim BEFORE invoking worker. Crash/uncertainty never auto-retries.
 const claim=await db.query("INSERT INTO cj_l6_foreman_dispatches(ai_sha256,utc_day,manifest,manifest_sha256,status) VALUES($1,$2,$3,$4,'RESERVED') ON CONFLICT DO NOTHING RETURNING ai_sha256",[ai.sha,manifest.utcDay,body,digest]);
 if(!claim.rowCount)return {status:'DISPATCH_DAILY_ATTEMPT_ALREADY_CLAIMED',task,executedTasks:0,paidCalls:0};
 let outcome,invoked=false;
 try{
  const read=await db.query('SELECT manifest,trim(manifest_sha256) AS sha,status FROM cj_l6_foreman_dispatches WHERE ai_sha256=$1',[ai.sha]);
  need(read.rowCount===1&&read.rows[0].sha===digest&&sha(read.rows[0].manifest)===digest&&read.rows[0].status==='RESERVED','DISPATCH_MANIFEST_READBACK');
  // Real workers recheck storage, provenance, queue leases and retry policy.
  invoked=true;const result=await (workers[task]??spec.worker)(db,admission.bounds);
  outcome=summarizeWorker(task,result);
  if(task==='adaptive_research'&&outcome.verifiedUnits===1){
   outcome=await verifyAdaptiveOutcome(db,outcome);
  }
 }catch{outcome={status:'DISPATCH_UNCERTAIN_NO_RETRY',verifiedUnits:0};}
 const report={...manifest,manifestSha256:digest,outcome,workerInvoked:invoked,executedTasks:invoked?1:0,paidCalls:0};
 const raw=JSON.stringify(report),hash=sha(raw);
 const save=await db.query("UPDATE cj_l6_foreman_dispatches SET status=$2,report=$3,report_sha256=$4,finished_at=now() WHERE ai_sha256=$1 AND status='RESERVED'",[ai.sha,outcome.status,raw,hash]);need(save.rowCount===1,'DISPATCH_SAVE_FAILED');
 const saved=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_l6_foreman_dispatches WHERE ai_sha256=$1',[ai.sha]);need(saved.rowCount===1&&saved.rows[0].sha===hash&&sha(saved.rows[0].report)===hash,'DISPATCH_RESULT_READBACK');
 return {status:'DISPATCH_ATTEMPT_VERIFIED',reportSha256:hash,...report};
}
