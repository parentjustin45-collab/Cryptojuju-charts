/* 6.6.5: one next-UTC-day renewal pilot, no extra daily API reservation.
 * Uses the exact human-approved completed seed plan. No indefinite delegation.
 * Existing dispatch & sequence guards still apply, no promotion, no trading. */
import {createHash} from 'node:crypto';
import {runForemanAi,RENEWAL_TASKS,dailyParent} from './level6-foreman-ai.mjs';
import {verifyAi,POLICY} from './level6-foreman-dispatch-shadow.mjs';
import {verifiedPrior} from './level6-foreman-sequence.mjs';
export const VERSION='CJ_L6_FOREMAN_RENEWAL_V1';
const sha=x=>createHash('sha256').update(x).digest('hex'),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),need=(v,m)=>{if(!v)throw Error(m)};
const day=n=>new Date(n).toISOString().slice(0,10),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const SELECT="SELECT packet,result,trim(packet_sha256) AS packet_sha,trim(result_sha256) AS result_sha,trim(parent_id) AS parent_id,created_at FROM cj_llm_research_attempts WHERE channel='foreman' AND status='FOREMAN_RECOMMENDATION_ONLY'";
export function buildCycleFeedback(ai,rows,seedDay){
 need(rows.length===ai.plan.plan.length&&rows.length>=1&&rows.length<=3,'RENEWAL_INCOMPLETE_SEED');
 const missions=[];let previous=null;
 for(let i=0;i<rows.length;i++){
  const row=rows[i],p=verifiedPrior(row,ai.sha,i===0),x=JSON.parse(row.report);
  need(p.ordinal===i+1&&p.task===ai.plan.plan[i].task&&RENEWAL_TASKS.includes(p.task)&&x.utcDay===seedDay&&day(p.finished)===seedDay,'RENEWAL_SEED_SCOPE');
  if(previous)need(p.previousReportSha256===previous.sha&&p.finished>=previous.finished,'RENEWAL_SEED_CHAIN');
  if(p.task==='adaptive_research')need(['HUMAN_REVIEW_ONLY','RETAIN_ORIGINAL_AND_ARCHIVE_COUNTEREVIDENCE'].includes(x.outcome.decision),'RENEWAL_TRAINING_DECISION');
  else need(Number.isSafeInteger(x.outcome.bars)&&x.outcome.bars>0,'RENEWAL_VERIFIED_BARS');
  missions.push({ordinal:p.ordinal,task:p.task,reportSha256:p.sha,verifiedUnits:1,...(p.task==='adaptive_research'?{trainingDecision:x.outcome.decision,holdoutUsed:false}:{verifiedBars:x.outcome.bars})});
  previous=p;
 }
 return {id:'R1',kind:'verified_prior_cycle',aiSha256:ai.sha,utcDay:seedDay,missions,noValidationOutcomeExport:true};
}
export async function loadSeed(db,env=process.env){
 const seed=env.CJ_L6_FOREMAN_APPROVED_AI_SHA;need(hex(seed),'RENEWAL_SEED_SHA');
 const a=await db.query(SELECT+' AND result_sha256=$1',[seed]);need(a.rowCount===1,'RENEWAL_SEED_PLAN');
 const row=a.rows[0],created=new Date(row.created_at).getTime(),seedDay=day(created),targetDay=day(created+86400000);
 const packet=JSON.parse(row.packet),original=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_l6_foreman_observations WHERE report_sha256=$1',[packet.observationSha256]);
 need(original.rowCount===1,'RENEWAL_SEED_OBSERVATION');
 const first=await db.query("SELECT manifest,trim(manifest_sha256) AS manifest_sha,report,trim(report_sha256) AS sha,status,finished_at FROM cj_l6_foreman_dispatches WHERE ai_sha256=$1 AND utc_day=$2",[seed,seedDay]);
 need(first.rowCount===1,'RENEWAL_SEED_FIRST_MISSION');
 const tail=await db.query("SELECT ordinal,manifest,trim(manifest_sha256) AS manifest_sha,report,trim(report_sha256) AS sha,status,finished_at FROM cj_l6_foreman_sequence WHERE ai_sha256=$1 AND utc_day=$2 ORDER BY ordinal",[seed,seedDay]);
 const rows=[first.rows[0],...tail.rows],last=new Date(rows.at(-1).finished_at).getTime();
 const ai=verifyAi(row,original.rows[0],last);
 const feedback=buildCycleFeedback(ai,rows,seedDay);
 return {seedDay,targetDay,feedback};
}
export async function inspectRenewal(db,{env=process.env,now=Date.now()}={}){
 if(env.CJ_L6_FOREMAN_RENEWAL_ENABLED!=='1')return {status:'RENEWAL_LOCKED',paidCalls:0};
 const seed=await loadSeed(db,env);
 return {status:'RENEWAL_SEED_VERIFIED',seedDay:seed.seedDay,targetDay:seed.targetDay,missions:seed.feedback.missions,feedbackSha256:sha(JSON.stringify(seed.feedback)),currentDay:day(now),paidCalls:0,noDispatch:true};
}
export async function runRenewalAi(db,{env=process.env,now=Date.now(),fetchImpl=fetch}={}){
 if(env.CJ_L6_FOREMAN_RENEWAL_ENABLED!=='1')return runForemanAi(db,{env,now,fetchImpl});
 const seed=await loadSeed(db,env);
 if(day(now)===seed.seedDay)return {status:'RENEWAL_WAITING_NEXT_UTC_DAY',targetDay:seed.targetDay,paidCalls:0};
 if(day(now)!==seed.targetDay)return runForemanAi(db,{env,now,fetchImpl});
 return runForemanAi(db,{env,now,fetchImpl,renewal:seed.feedback});
}
export function approvalPolicy(ai,packet,feedback){
 need(packet.evidence.filter(e=>e.id==='R1').length===1&&same(packet.evidence.find(e=>e.id==='R1'),feedback),'RENEWAL_FEEDBACK_MISMATCH');
 need(packet.allowedRecommendations.every(x=>RENEWAL_TASKS.includes(x.task))&&ai.plan.plan.length>=1&&ai.plan.plan.length<=3&&ai.plan.plan.every(x=>RENEWAL_TASKS.includes(x.task))&&ai.plan.plan.some(x=>x.evidence_ids.includes('R1')),'RENEWAL_TASK_SCOPE');
 return {version:VERSION,seedAiSha256:feedback.aiSha256,aiSha256:ai.sha,feedbackSha256:sha(JSON.stringify(feedback)),tasks:ai.plan.plan.map(x=>x.task),maxMissions:3,noExtraPaidCalls:true,noPromotion:true,noTrading:true,noScheduleChanges:true};
}
export async function renewalDispatchEnvironment(db,{env=process.env,now=Date.now()}={}){
 if(env.CJ_L6_FOREMAN_RENEWAL_ENABLED!=='1'||env.CJ_L6_FOREMAN_DISPATCH_ENABLED!=='1'||env.CJ_L6_FOREMAN_SEQUENCE_ENABLED!=='1')return {env,status:'RENEWAL_NOT_ENABLED'};
 const seed=await loadSeed(db,env);
 if(day(now)!==seed.targetDay)return {env,status:'RENEWAL_OUTSIDE_TARGET_DAY'};
 const a=await db.query(SELECT+' AND parent_id=$1',[dailyParent(now)]);
 if(a.rowCount!==1)return {env,status:'RENEWAL_AWAITING_NEW_PLAN'};
 const row=a.rows[0],age=now-new Date(row.created_at).getTime();
 if(age<0||age>POLICY.maxAiAgeMs)return {env,status:'RENEWAL_PLAN_EXPIRED'};
 const packet=JSON.parse(row.packet),src=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_l6_foreman_observations WHERE report_sha256=$1',[packet.observationSha256]);
 need(src.rowCount===1,'RENEWAL_NEW_OBSERVATION');
 const ai=verifyAi(row,src.rows[0],now),policy=approvalPolicy(ai,packet,seed.feedback),report={...policy,utcDay:seed.targetDay},raw=JSON.stringify(report),digest=sha(raw);
 await db.query("CREATE TABLE IF NOT EXISTS cj_l6_foreman_renewal_approvals (utc_day date PRIMARY KEY,ai_sha256 char(64) UNIQUE NOT NULL,report text NOT NULL,report_sha256 char(64) NOT NULL,created_at timestamptz NOT NULL DEFAULT now())");
 await db.query("INSERT INTO cj_l6_foreman_renewal_approvals(utc_day,ai_sha256,report,report_sha256) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",[seed.targetDay,ai.sha,raw,digest]);
 const saved=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_l6_foreman_renewal_approvals WHERE utc_day=$1',[seed.targetDay]);
 need(saved.rowCount===1&&saved.rows[0].sha===digest&&sha(saved.rows[0].report)===digest,'RENEWAL_APPROVAL_READBACK');
 return {env:{...env,CJ_L6_FOREMAN_APPROVED_AI_SHA:ai.sha,CJ_L6_FOREMAN_RENEWAL_APPROVED:'1'},status:'RENEWAL_PLAN_APPROVED_BY_POLICY',reportSha256:digest,tasks:policy.tasks,paidCalls:0};
}
