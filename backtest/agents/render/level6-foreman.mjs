/* Level 6.6: deterministic foreman, SHADOW ONLY.
 * Read aggregate metadata, never signal results, keys, or change schedules.
 * CPU and memory use cgroup counters when available; missing metrics stay null. */
import {readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {storageState} from './storage-policy.mjs';
import {adaptiveDispatchReadiness} from './adaptive-dispatch-eligibility.mjs';
import {configuration,MAX_DAILY_CALLS,RESERVE_MICRO_USD,CATCHUP_BUDGET_MICROS,reservationAllowance,readCatchupCounts} from './llm-research.mjs';
export const VERSION='CJ_L6_FOREMAN_SHADOW_V1';
const instance=randomUUID();
const MiB=1048576,sha=x=>createHash('sha256').update(x).digest('hex');
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const need=(v,m)=>{if(!v)throw Error(m)};
const QUEUES=Object.freeze([
 {id:'bitunix_expansion',table:'cj_l6_expansion_windows',maxAttempts:5,flag:'CJ_L6_EXPANSION_ENABLED',bars:true,priority:65},
 {id:'binance_collection',table:'cj_binance_um_archive_queue',maxAttempts:5,flag:'CJ_BINANCE_ARCHIVES_ENABLED',bars:true,priority:65},
 {id:'older_history',table:'cj_older_history_windows',maxAttempts:5,flag:'CJ_OLDER_HISTORY_ENABLED',bars:true,priority:80},
 {id:'adaptive_research',table:'cj_adaptive_research',maxAttempts:3,flag:'CJ_ADAPTIVE_RESEARCH_ENABLED',bars:false,priority:55},
 {id:'individual_research',table:'cj_autonomous_experiments',maxAttempts:3,flag:'CJ_AUTONOMOUS_EXPERIMENTS_ENABLED',bars:false,priority:50}
]);
async function readText(p,reader){try{return (await reader(p,'utf8')).trim();}catch{return null;}}
function number(raw){return typeof raw==='string'&&/^\d+$/.test(raw)&&Number.isSafeInteger(Number(raw))?Number(raw):null;}
export async function resourceSample(reader=readFile,now=Date.now()){
 const [mem,max,cpu,stat,oldMem,oldMax,oldCpu,oldQuota,oldPeriod]=await Promise.all([
 '/sys/fs/cgroup/memory.current','/sys/fs/cgroup/memory.max','/sys/fs/cgroup/cpu.max','/sys/fs/cgroup/cpu.stat',
 '/sys/fs/cgroup/memory/memory.usage_in_bytes','/sys/fs/cgroup/memory/memory.limit_in_bytes','/sys/fs/cgroup/cpuacct/cpuacct.usage',
 '/sys/fs/cgroup/cpu/cpu.cfs_quota_us','/sys/fs/cgroup/cpu/cpu.cfs_period_us'].map(p=>readText(p,reader)));
 const parts=(cpu??'').split(/\s+/),quota=number(parts[0]),period=number(parts[1]),oq=number(oldQuota),op=number(oldPeriod);
 const limit=number(max)??number(oldMax),usage=number(mem)??number(oldMem),v2=number(stat?.match(/(?:^|\n)usage_usec\s+(\d+)/)?.[1]);
 const old=number(oldCpu);
 return {instance,sampleMs:now,rssBytes:process.memoryUsage().rss,memoryBytes:usage,memoryLimitBytes:limit&&limit<2**50?limit:null,cpuUsageMicros:v2??(old===null?null:old/1000),cpuQuotaCores:quota>0&&period>0?quota/period:oq>0&&op>0?oq/op:null,counterSource:v2!==null?'cgroup_v2':old!==null?'cgroup_v1':null};
}
export function resourcePressure(sample,previous){
 const mem=finite(sample.memoryBytes)&&sample.memoryLimitBytes>0?sample.memoryBytes/sample.memoryLimitBytes:null;
 const elapsed=previous?sample.sampleMs-previous.sampleMs:0;
 const delta=previous&&finite(sample.cpuUsageMicros)&&finite(previous.cpuUsageMicros)?sample.cpuUsageMicros-previous.cpuUsageMicros:null;
 const cpu=elapsed>=1000&&elapsed<=3600000&&delta!==null&&delta>=0&&sample.instance===previous.instance&&sample.counterSource===previous.counterSource&&sample.cpuQuotaCores>0&&sample.cpuQuotaCores===previous.cpuQuotaCores?delta/(elapsed*1000*sample.cpuQuotaCores):null;
 const high=sample.rssBytes>=350*MiB||(mem!==null&&mem>=.85)||(cpu!==null&&cpu>=.85);
 const caution=sample.rssBytes>=280*MiB||(mem!==null&&mem>=.70)||(cpu!==null&&cpu>=.65);
 return {memoryRatio:mem,cpuRatio:cpu,cpuWindowMs:cpu===null?null:elapsed,status:high?'HIGH':caution?'CAUTION':mem===null||cpu===null?'UNKNOWN':'NORMAL'};
}
export function budgetState({daily,monthly,budgetMicros,configured,catchupReserved=0,llmDue=0}){
 need(Number.isSafeInteger(daily)&&daily>=0&&Number.isSafeInteger(monthly)&&monthly>=0,'FOREMAN_BUDGET_COUNTS');
 const policy=configured?reservationAllowance({daily,monthly,budgetMicros,catchupReserved,llmDue}):{dailyLimit:MAX_DAILY_CALLS,availableReservations:0};
 return {dailyReserved:daily,monthlyReservedMicros:monthly,monthlyBudgetMicros:configured?budgetMicros:null,reservationMicros:RESERVE_MICRO_USD,...policy,status:!configured?'NOT_CONFIGURED':policy.availableReservations===0?'BUDGET_LIMIT':'AVAILABLE'};
}
export function recommend(snapshot){
 const {queues,pressure,storage,budget,validation,structured,llm}=snapshot,alerts=[],candidates=[];
 for(const q of queues){
  if(!q.present){alerts.push({task:q.id,reason:'QUEUE_UNAVAILABLE'});continue;}
  if(q.blocked||q.exhausted||q.expiredRunning)alerts.push({task:q.id,reason:'BLOCKED_OR_EXPIRED_WORK',blocked:q.blocked,exhausted:q.exhausted,expiredRunning:q.expiredRunning});
  if(q.retry&&!q.due)alerts.push({task:q.id,reason:'WAITING_RETRY_BACKOFF',count:q.retry});
  if(q.enabled&&q.due>0)candidates.push({task:q.id,score:q.priority+Math.min(15,Math.floor(Math.log2(q.due+1))),reason:'ELIGIBLE_QUEUE_WORK',pending:q.due});
 }
 if(validation.enabled&&validation.remaining>0)candidates.push({task:'frozen_validation',score:90,reason:'PREDECLARED_VALIDATION_PENDING',pending:validation.remaining});
 if(structured.enabled&&structured.due>0)candidates.push({task:'structured_execution',score:95,reason:'COMPLETED_AI_PROPOSAL_AWAITS_TEST',pending:structured.due});
 if(budget.status==='AVAILABLE'&&llm?.due>0)candidates.push({task:'llm_research',score:75,reason:'UNATTEMPTED_EVIDENCE_WITHIN_BUDGET',pending:llm.due});
 if(budget.status==='BUDGET_LIMIT')alerts.push({task:'llm_research',reason:'BUDGET_LIMIT'});
 if(storage.warning)alerts.push({task:'all_writes',reason:'STORAGE_GUARD'});
 if(pressure.status!=='NORMAL')alerts.push({task:'resources',reason:'RESOURCE_'+pressure.status});
 const ranked=candidates.sort((a,b)=>b.score-a.score||a.task.localeCompare(b.task));
 const recommendation=storage.warning?'PAUSE_NEW_WRITES':pressure.status==='HIGH'?'DEFER_HEAVY_WORK':pressure.status==='UNKNOWN'?'VERIFY_RESOURCE_METRICS':pressure.status==='CAUTION'?'PREFER_BOUNDED_WORK':ranked.length?'RECOMMEND_NEXT_TASK':'NO_ELIGIBLE_WORK';
 return {recommendation,ranked,alerts,mode:'OBSERVATION_ONLY',executedTasks:0,noScheduleChanges:true,noBudgetChanges:true,noPromotion:true,noTrading:true};
}
async function exists(db,table){return Boolean((await db.query('SELECT to_regclass($1) AS t',['public.'+table])).rows[0]?.t);}
async function readQueue(db,q,env){
 const enabled=env[q.flag]==='1';
 if(!await exists(db,q.table))return {id:q.id,present:false,enabled,priority:q.priority};
 // Table names only from immutable allowlist, no user input.
 const z=await db.query("SELECT count(*)::int AS total,count(*) FILTER(WHERE status='COMPLETED' OR status='VERIFIED')::int AS complete,count(*) FILTER(WHERE status='PENDING')::int AS pending,count(*) FILTER(WHERE status='RETRY')::int AS retry,count(*) FILTER(WHERE status='BLOCKED')::int AS blocked,count(*) FILTER(WHERE status='RUNNING' AND lease_until<=now())::int AS expired_running,count(*) FILTER(WHERE status IN ('PENDING','RETRY','RUNNING') AND attempts >=$1)::int AS exhausted,count(*) FILTER(WHERE attempts<$1 AND (status='PENDING' OR (status IN ('RUNNING','RETRY') AND lease_until<=now())))::int AS due"+(q.bars?",coalesce(sum(bars) FILTER(WHERE status='VERIFIED'),0)::bigint AS verified_bars,coalesce(sum(bars),0)::bigint AS target_bars":"")+" FROM "+q.table,[q.maxAttempts]);
 const x=z.rows[0];const scoped=q.id==='adaptive_research'?await adaptiveDispatchReadiness(db):{};return {id:q.id,present:true,enabled,priority:q.priority,total:Number(x.total),complete:Number(x.complete),pending:Number(x.pending),retry:Number(x.retry),blocked:Number(x.blocked),expiredRunning:Number(x.expired_running),exhausted:Number(x.exhausted),due:Number(x.due),...scoped,...(q.bars?{verifiedBars:Number(x.verified_bars),targetBars:Number(x.target_bars)}:{})};
}
export async function runForemanObservation(db,{env=process.env,now=Date.now(),reader=readFile}={}){
 const cap=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');
 const storage=storageState(Number(cap.rows[0]?.bytes));
 if(storage.warning)return {status:'FOREMAN_STORAGE_GUARD',mode:'OBSERVATION_ONLY',storage,noScheduleChanges:true,paidCalls:0};
 await db.query("CREATE TABLE IF NOT EXISTS cj_l6_foreman_observations (slot timestamptz PRIMARY KEY,report text NOT NULL,report_sha256 char(64) NOT NULL,created_at timestamptz NOT NULL DEFAULT now())");
 const slot=new Date(Math.floor(now/300000)*300000).toISOString();
 const prev=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_l6_foreman_observations ORDER BY slot DESC LIMIT 1');
 let previous=null;if(prev.rowCount){need(sha(prev.rows[0].report)===prev.rows[0].sha,'FOREMAN_PREVIOUS_SHA');previous=JSON.parse(prev.rows[0].report);if(previous.slot===slot)return {status:'FOREMAN_SLOT_ALREADY_OBSERVED',slot,paidCalls:0};}
 const sample=await resourceSample(reader,now),pressure=resourcePressure(sample,previous?.sample);
 const queues=[];for(const q of QUEUES)queues.push(await readQueue(db,q,env));
 const cfg=configuration(env);let daily=0,monthly=0;
 const ledgerPresent=await exists(db,'cj_llm_research_attempts');
 if(ledgerPresent){
  const b=await db.query("SELECT coalesce(sum(reserved_micros) FILTER(WHERE created_at>=date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'),0)::bigint AS month,count(*) FILTER(WHERE created_at>=date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')::int AS day FROM cj_llm_research_attempts");
  daily=Number(b.rows[0].day);monthly=Number(b.rows[0].month);
 }
 const catchup=ledgerPresent&&cfg.budgetMicros===CATCHUP_BUDGET_MICROS?await readCatchupCounts(db):{};
 const budget=budgetState({daily,monthly,budgetMicros:cfg.budgetMicros,configured:cfg.status==='READY'&&ledgerPresent,...catchup});
 let done=0;if(await exists(db,'cj_l6_validation_reports'))done=Number((await db.query('SELECT count(*)::int AS n FROM cj_l6_validation_reports')).rows[0].n);
 const validation={enabled:env.CJ_L6_VALIDATION_ENABLED==='1',completed:done,remaining:Math.max(0,8-done)};
 let due=0;
 if(await exists(db,'cj_llm_research_attempts')&&await exists(db,'cj_llm_structured_executions')&&await exists(db,'cj_adaptive_research')){
  due=Number((await db.query("SELECT count(*)::int AS n FROM cj_llm_research_attempts l JOIN cj_adaptive_research a ON a.id=coalesce(l.origin_parent_id,l.parent_id) LEFT JOIN cj_llm_structured_executions x ON x.attempt_id=l.id WHERE l.status='HUMAN_REVIEW_ONLY' AND a.status='COMPLETED' AND a.timeframe=ANY($1::text[]) AND l.result::jsonb ? 'experimentRule' AND x.attempt_id IS NULL",[['1d','4h','1h']])).rows[0].n);
 }
 const structured={enabled:env.CJ_L5_STRUCTURED_EXECUTION_ENABLED==='1',due,scope:'CORE_TIMEFRAMES_ONLY_OBSERVED'};
 let llmDue=0;
 if(ledgerPresent&&await exists(db,'cj_adaptive_research')&&await exists(db,'cj_autonomous_experiments'))llmDue=Number((await db.query("SELECT count(*)::int AS n FROM cj_adaptive_research a JOIN cj_autonomous_experiments p ON p.id=a.parent_id LEFT JOIN cj_llm_research_attempts l ON l.parent_id=a.id WHERE a.status='COMPLETED' AND p.status='COMPLETED' AND l.id IS NULL")).rows[0].n);
 const llm={due:llmDue,ledgerPresent};
 const snapshot={version:VERSION,slot,sample,pressure,storage,queues,budget,validation,structured,llm};
 const report={...snapshot,...recommend(snapshot)},body=JSON.stringify(report),digest=sha(body);
 need(Buffer.byteLength(body)<30000,'FOREMAN_REPORT_LIMIT');
 await db.query('INSERT INTO cj_l6_foreman_observations(slot,report,report_sha256) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[slot,body,digest]);
 const saved=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_l6_foreman_observations WHERE slot=$1',[slot]);
 need(saved.rowCount===1&&sha(saved.rows[0].report)===saved.rows[0].sha,'FOREMAN_READBACK');
 const verified=JSON.parse(saved.rows[0].report);
 return {status:'FOREMAN_OBSERVATION_VERIFIED',reportSha256:saved.rows[0].sha,...verified,paidCalls:0};
}
