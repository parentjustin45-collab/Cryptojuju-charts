/* 6.6.6 recurring renewal, opt-in. Close expired cycles using only
 * persisted verified mission receipts. Missing missions are NOT successes.
 * One daily paid foreman reservation; no expanded task/worker authority. */
import {createHash} from 'node:crypto';
import {loadSeed,approvalPolicy} from './level6-foreman-renewal.mjs';
import {runForemanAi,dailyParent,RENEWAL_TASKS} from './level6-foreman-ai.mjs';
import {verifyAi,POLICY} from './level6-foreman-dispatch-shadow.mjs';
import {verifiedPrior} from './level6-foreman-sequence.mjs';
export const VERSION='CJ_L6_FOREMAN_RECURRING_V1';
const sha=x=>createHash('sha256').update(x).digest('hex'),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),need=(v,m)=>{if(!v)throw Error(m)};
const day=n=>new Date(n).toISOString().slice(0,10),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const SELECT="SELECT packet,result,trim(packet_sha256) AS packet_sha,trim(result_sha256) AS result_sha,trim(parent_id) AS parent_id,created_at FROM cj_llm_research_attempts WHERE channel='foreman' AND status='FOREMAN_RECOMMENDATION_ONLY'";
export function closeCycle(ai,rows,utcDay,created,now){
 need(hex(ai.sha)&&day(created)===utcDay&&now>=created+POLICY.maxAiAgeMs,'RECURRING_CYCLE_STILL_ACTIVE');
 const tasks=ai.plan.plan.map(s=>s.task);
 need(tasks.length>=1&&tasks.length<=3&&new Set(tasks).size===tasks.length&&tasks.every(t=>RENEWAL_TASKS.includes(t))&&rows.length<=tasks.length,'RECURRING_TASK_SCOPE');
 const missions=[];let prev=null;
 for(const [i,row] of rows.entries()){
  // Any uncertain/failed reservation blocks rollover for human review.
  need(row.status==='VERIFIED_ONE_UNIT','RECURRING_UNVERIFIED_RESERVATION');
  const p=verifiedPrior(row,ai.sha,i===0),x=JSON.parse(row.report);
  need(p.ordinal===i+1&&p.task===tasks[i]&&x.utcDay===utcDay&&day(p.finished)===utcDay&&p.finished>=created&&p.finished<=created+POLICY.maxAiAgeMs&&(!prev||(p.previousReportSha256===prev.sha&&p.finished>=prev.finished)),'RECURRING_MISSION_CHAIN');
  if(p.task==='adaptive_research')need(['HUMAN_REVIEW_ONLY','RETAIN_ORIGINAL_AND_ARCHIVE_COUNTEREVIDENCE'].includes(x.outcome.decision),'RECURRING_TRAINING_DECISION');
  else need(Number.isSafeInteger(x.outcome.bars)&&x.outcome.bars>0,'RECURRING_VERIFIED_BARS');
  missions.push({ordinal:i+1,task:p.task,status:'VERIFIED_ONE_UNIT',reportSha256:p.sha,verifiedUnits:1,...(p.task==='adaptive_research'?{trainingDecision:x.outcome.decision,holdoutUsed:false}:{verifiedBars:x.outcome.bars})});
  prev=p;
 }
 for(let i=rows.length;i<tasks.length;i++)missions.push({ordinal:i+1,task:tasks[i],status:'NOT_EXECUTED_WINDOW_EXPIRED',verifiedUnits:0});
 return {id:'R1',kind:'verified_prior_cycle',cycleProtocol:VERSION,aiSha256:ai.sha,utcDay,missions,verifiedMissions:rows.length,deferredMissions:tasks.length-rows.length,noValidationOutcomeExport:true};
}
async function schema(db){
 await db.query("CREATE TABLE IF NOT EXISTS cj_l6_foreman_renewal_approvals (utc_day date PRIMARY KEY,ai_sha256 char(64) UNIQUE NOT NULL,report text NOT NULL,report_sha256 char(64) NOT NULL,created_at timestamptz NOT NULL DEFAULT now())");
 await db.query("CREATE TABLE IF NOT EXISTS cj_l6_foreman_cycle_closures (utc_day date PRIMARY KEY,ai_sha256 char(64) UNIQUE NOT NULL,report text NOT NULL,report_sha256 char(64) NOT NULL,created_at timestamptz NOT NULL DEFAULT now())");
}
async function planFor(db,d){
 const q=await db.query(SELECT+' AND parent_id=$1',[dailyParent(Date.parse(d+'T00:00:00Z'))]);
 need(q.rowCount<=1,'RECURRING_MULTIPLE_PLANS');return q.rows[0]??null;
}
async function verifyPlan(db,row,now){
 const packet=JSON.parse(row.packet),src=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_l6_foreman_observations WHERE report_sha256=$1',[packet.observationSha256]);
 need(src.rowCount===1,'RECURRING_OBSERVATION_MISSING');
 return {packet,ai:verifyAi(row,src.rows[0],now)};
}
async function receipts(db,ai,d){
 const first=await db.query("SELECT manifest,trim(manifest_sha256) AS manifest_sha,report,trim(report_sha256) AS sha,status,finished_at FROM cj_l6_foreman_dispatches WHERE utc_day=$1 AND ai_sha256=$2",[d,ai.sha]);
 const tail=await db.query("SELECT ordinal,manifest,trim(manifest_sha256) AS manifest_sha,report,trim(report_sha256) AS sha,status,finished_at FROM cj_l6_foreman_sequence WHERE utc_day=$1 AND ai_sha256=$2 ORDER BY ordinal",[d,ai.sha]);
 need(first.rowCount<=1&&(first.rowCount===1||tail.rowCount===0),'RECURRING_RECEIPT_PREFIX');
 return [...first.rows,...tail.rows];
}
function approval(ai,packet,feedback,d){
 return {...approvalPolicy(ai,packet,feedback),utcDay:d};
}
async function checkApproval(db,d,ai,expected,hasReceipts){
 const q=await db.query("SELECT trim(ai_sha256) AS ai,report,trim(report_sha256) AS sha FROM cj_l6_foreman_renewal_approvals WHERE utc_day=$1",[d]);
 if(!q.rowCount){need(!hasReceipts,'RECURRING_MISSING_APPROVAL');return;}
 const raw=JSON.stringify(expected);
 need(q.rowCount===1&&q.rows[0].ai===ai.sha&&q.rows[0].report===raw&&q.rows[0].sha===sha(raw),'RECURRING_APPROVAL_PROOF');
}
export async function refreshCycleMemory(db,{env=process.env,now=Date.now()}={}){
 if(env.CJ_L6_FOREMAN_RECURRING_ENABLED!=='1')return {status:'RECURRING_LOCKED',paidCalls:0};
 const seed=await loadSeed(db,env);await schema(db);
 // Start from original approved pilot, walk only verified closures in UTC order.
 // At most one year of bounded metadata; no market data or LLM calls.
 const current=day(now),start=Date.parse(seed.targetDay+'T00:00:00Z'),days=Math.floor((Date.parse(current+'T00:00:00Z')-start)/86400000);
 need(days>=0&&days<=366,'RECURRING_REVIEW_HORIZON');
 const existing=await db.query("SELECT to_char(utc_day,'YYYY-MM-DD') AS utc_day,trim(ai_sha256) AS ai,report,trim(report_sha256) AS sha FROM cj_l6_foreman_cycle_closures ORDER BY utc_day");
 const byDay=new Map(existing.rows.map(r=>[r.utc_day,r]));
 let feedback=seed.feedback,lastClosed=null,closureSha=null,active=null;
 for(let i=0;i<=days;i++){
  const d=day(start+i*86400000),saved=byDay.get(d);
  if(saved){
   need(sha(saved.report)===saved.sha,'RECURRING_CLOSURE_SHA');
   const r=JSON.parse(saved.report);
   need(r.version===VERSION&&r.utcDay===d&&r.previousFeedbackSha256===sha(JSON.stringify(feedback))&&r.feedback?.cycleProtocol===VERSION&&r.feedback.aiSha256===saved.ai&&r.feedback.utcDay===d&&r.feedback.noValidationOutcomeExport===true,'RECURRING_CLOSURE_CHAIN');
   feedback=r.feedback;lastClosed=d;closureSha=saved.sha;continue;
  }
  const row=await planFor(db,d);if(!row)continue;
  const created=new Date(row.created_at).getTime();
  const {packet,ai}=await verifyPlan(db,row,created),expected=approval(ai,packet,feedback,d);
  if(now<created+POLICY.maxAiAgeMs&&d===current){active={row,ai,expected,feedback};break;}
  const rs=await receipts(db,ai,d);await checkApproval(db,d,ai,expected,rs.length>0);
  const next=closeCycle(ai,rs,d,created,now),report={version:VERSION,utcDay:d,previousFeedbackSha256:sha(JSON.stringify(feedback)),feedback:next,noTrading:true,noPromotion:true,paidCalls:0};
  const raw=JSON.stringify(report),digest=sha(raw);
  await db.query("INSERT INTO cj_l6_foreman_cycle_closures(utc_day,ai_sha256,report,report_sha256) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",[d,ai.sha,raw,digest]);
  const back=await db.query("SELECT report,trim(report_sha256) AS sha FROM cj_l6_foreman_cycle_closures WHERE utc_day=$1",[d]);
  need(back.rowCount===1&&back.rows[0].report===raw&&back.rows[0].sha===digest,'RECURRING_CLOSURE_READBACK');
  feedback=next;lastClosed=d;closureSha=digest;
 }
 return {status:active?'RECURRING_ACTIVE_PLAN':'RECURRING_MEMORY_VERIFIED',currentDay:current,lastClosed,closureSha,feedback,active,paidCalls:0};
}
export async function inspectRecurring(db,opts={}){
 const {active,...r}=await refreshCycleMemory(db,opts);return {...r,activePlan:active?.ai.sha??null,noDispatch:true};
}
export async function runRecurringAi(db,{env=process.env,now=Date.now(),fetchImpl=fetch}={}){
 const r=await refreshCycleMemory(db,{env,now});
 if(r.status==='RECURRING_LOCKED'||r.active||r.lastClosed===day(now))return {status:r.active?'RECURRING_PLAN_ACTIVE':r.status==='RECURRING_LOCKED'?r.status:'RECURRING_CYCLE_ALREADY_CLOSED',paidCalls:0};
 return runForemanAi(db,{env,now,fetchImpl,renewal:r.feedback});
}
export async function recurringDispatchEnvironment(db,{env=process.env,now=Date.now()}={}){
 const locked={...env,CJ_L6_FOREMAN_DISPATCH_ENABLED:'0'};
 if(env.CJ_L6_FOREMAN_RECURRING_ENABLED!=='1'||env.CJ_L6_FOREMAN_RENEWAL_ENABLED!=='1'||env.CJ_L6_FOREMAN_DISPATCH_ENABLED!=='1'||env.CJ_L6_FOREMAN_SEQUENCE_ENABLED!=='1')return {env:locked,status:'RECURRING_NOT_ENABLED',paidCalls:0};
 const r=await refreshCycleMemory(db,{env,now});
 if(!r.active)return {env:locked,status:'RECURRING_NO_ACTIVE_PLAN',lastClosed:r.lastClosed,paidCalls:0};
 const {ai,expected}=r.active,raw=JSON.stringify(expected),digest=sha(raw);
 await db.query("INSERT INTO cj_l6_foreman_renewal_approvals(utc_day,ai_sha256,report,report_sha256) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",[r.currentDay,ai.sha,raw,digest]);
 await checkApproval(db,r.currentDay,ai,expected,true);
 return {env:{...env,CJ_L6_FOREMAN_APPROVED_AI_SHA:ai.sha,CJ_L6_FOREMAN_RENEWAL_APPROVED:'1'},status:'RECURRING_PLAN_APPROVED_BY_POLICY',reportSha256:digest,tasks:expected.tasks,paidCalls:0};
}
