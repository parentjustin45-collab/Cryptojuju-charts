/* 6.6.3 phase A: shadow dispatch admission. No worker invocation, schedule
 * mutation, paid call, trading, promotion or code generation. */
import {createHash} from 'node:crypto';
import {VERSION as AI_VERSION,dailyParent,requestBody,validatePlan} from './level6-foreman-ai.mjs';
import {VERSION as OBS_VERSION,recommend} from './level6-foreman.mjs';
import {storageState} from './storage-policy.mjs';
export const VERSION='CJ_L6_FOREMAN_DISPATCH_SHADOW_V1';
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(v,m)=>{if(!v)throw Error(m)};
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export const POLICY=Object.freeze({maxSimulatedTasks:1,maxObservationAgeMs:30*60000,maxAiAgeMs:6*3600000,maxRssBytes:280*1048576,noPaidDispatch:true,noExecution:true});
const bounds=Object.freeze({
 bitunix_expansion:{maxWindows:1,maxElapsedMs:45000},
 binance_collection:{maxArchives:1,maxElapsedMs:45000},
 older_history:{maxWindows:1,maxElapsedMs:45000},
 individual_research:{maxCases:1},
 adaptive_research:{maxCases:1},
 frozen_validation:{maxCases:1},
 structured_execution:{maxCases:1}
});
export function verifyObservation(row,now){
 need(row&&hex(row.sha)&&sha(row.report)===row.sha,'DISPATCH_OBSERVATION_SHA');
 const x=JSON.parse(row.report);
 need(x.version===OBS_VERSION&&x.mode==='OBSERVATION_ONLY'&&x.executedTasks===0&&x.noScheduleChanges===true&&x.noBudgetChanges===true&&x.noTrading===true&&x.noPromotion===true,'DISPATCH_OBSERVATION_POLICY');
 need(Number.isSafeInteger(x.sample?.sampleMs)&&now>=x.sample.sampleMs&&now-x.sample.sampleMs<=POLICY.maxObservationAgeMs,'DISPATCH_OBSERVATION_STALE');
 const expected=recommend(x);
 for(const [k,v] of Object.entries(expected))need(same(v,x[k]),'DISPATCH_OBSERVATION_DECISION');
 return x;
}
export function verifyAi(row,original,now){
 need(row&&hex(row.packet_sha)&&hex(row.result_sha)&&sha(row.packet)===row.packet_sha&&sha(row.result)===row.result_sha,'DISPATCH_AI_SHA');
 const packet=JSON.parse(row.packet),r=JSON.parse(row.result),created=new Date(row.created_at).getTime();
 need(Number.isFinite(created)&&now>=created&&now-created<=POLICY.maxAiAgeMs&&packet.parentId===dailyParent(now)&&packet.parentId===dailyParent(created)&&packet.parentId===row.parent_id,'DISPATCH_AI_STALE');
 need(packet.version===AI_VERSION&&packet.channel==='foreman'&&packet.source==='CryptoJujuAggregateResearch'&&packet.policy?.recommendationsOnly===true&&packet.policy?.noDispatch===true&&packet.policy?.noValidationOutcomeExport===true,'DISPATCH_PACKET_POLICY');
 need(original&&original.sha===packet.observationSha256&&sha(original.report)===original.sha,'DISPATCH_AI_OBSERVATION_SHA');
 const at=new Date(packet.observedAt).getTime();const o=verifyObservation(original,at);
 need(o.sample.sampleMs===at&&created>=at&&created-at<=POLICY.maxObservationAgeMs,'DISPATCH_AI_OBSERVATION_TIME');
 need(r.version===AI_VERSION&&r.status==='FOREMAN_RECOMMENDATION_ONLY'&&r.packetSha256===row.packet_sha&&r.observationSha256===original.sha&&r.requestSha256===sha(JSON.stringify(requestBody(packet)))&&r.noDispatch===true&&r.noScheduleChanges===true&&r.noBudgetChanges===true&&r.noPromotion===true&&r.noTrading===true,'DISPATCH_AI_POLICY');
 return {sha:row.result_sha,plan:validatePlan(r.plan,packet)};
}
export function simulateAdmission(observation,ai=null,{rssBytes=0,storageWarning=false}={}){
 const mode=ai?'VERIFIED_AI_PLAN_SHADOW':'DETERMINISTIC_REHEARSAL_NOT_AI';
 const ranked=ai?ai.plan.plan.map(x=>x.task):observation.ranked.map(x=>x.task);
 const ready=new Set(observation.ranked.filter(x=>x.pending>0).map(x=>x.task));
 const safe=observation.pressure.status==='NORMAL'&&!observation.storage.warning&&!storageWarning&&rssBytes<POLICY.maxRssBytes;
 const decisions=[];let selected=null;
 for(const task of ranked){
  let decision;
  if(!Object.hasOwn(bounds,task))decision='NOT_DISPATCHABLE_IN_SHADOW_V1';
  else if(!safe)decision='DEFER_RESOURCE_OR_STORAGE_GUARD';
  else if(!ready.has(task))decision='DEFER_NO_LONGER_READY';
  else if(selected)decision='DEFER_SINGLE_TASK_LIMIT';
  else{decision='WOULD_ADMIT_BOUNDED_TASK';selected={task,bounds:bounds[task]};}
  decisions.push({task,decision});
 }
 return {mode,selected,decisions,resourceStatus:observation.pressure.status,liveStorageWarning:storageWarning,liveRssBytes:rssBytes,status:selected?'SHADOW_ADMISSION_SIMULATED':'SHADOW_NO_TASK_ADMITTED',executedTasks:0,paidCalls:0,noExecution:true,noScheduleChanges:true,noBudgetChanges:true,noPromotion:true,noTrading:true};
}
export async function runDispatchShadow(db,{now=Date.now(),env=process.env}={}){
 if(env.CJ_L6_FOREMAN_DISPATCH_SHADOW_ENABLED!=='1')return {status:'DISPATCH_SHADOW_DISABLED',paidCalls:0};
 const cap=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes'),storage=storageState(Number(cap.rows[0]?.bytes));
 if(storage.warning)return {status:'DISPATCH_SHADOW_STORAGE_GUARD',paidCalls:0,executedTasks:0};
 const q=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_l6_foreman_observations ORDER BY slot DESC LIMIT 1');
 if(!q.rowCount)return {status:'DISPATCH_SHADOW_AWAITING_OBSERVATION',paidCalls:0};
 const o=q.rows[0],observation=verifyObservation(o,now);
 const a=await db.query("SELECT packet,result,trim(packet_sha256) AS packet_sha,trim(result_sha256) AS result_sha,trim(parent_id) AS parent_id,created_at FROM cj_llm_research_attempts WHERE channel='foreman' AND status='FOREMAN_RECOMMENDATION_ONLY' AND parent_id=$1",[dailyParent(now)]);
 let ai=null;
 if(a.rowCount){
  const row=a.rows[0],age=now-new Date(row.created_at).getTime();
  if(age>=0&&age<=POLICY.maxAiAgeMs){
   const p=JSON.parse(row.packet);
   const source=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_l6_foreman_observations WHERE report_sha256=$1',[p.observationSha256]);
   need(source.rowCount===1,'DISPATCH_AI_OBSERVATION_MISSING');ai=verifyAi(row,source.rows[0],now);
  }
 }
 const id=sha(JSON.stringify([VERSION,o.sha,ai?.sha??null]));
 await db.query("CREATE TABLE IF NOT EXISTS cj_l6_foreman_dispatch_shadows (id char(64) PRIMARY KEY,report text NOT NULL,report_sha256 char(64) NOT NULL,created_at timestamptz NOT NULL DEFAULT now())");
 const existing=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_l6_foreman_dispatch_shadows WHERE id=$1',[id]);
 if(existing.rowCount){const x=existing.rows[0];need(sha(x.report)===x.sha,'DISPATCH_READBACK');return {status:'DISPATCH_SHADOW_ALREADY_RECORDED',id,paidCalls:0,executedTasks:0};}
 const r=simulateAdmission(observation,ai,{rssBytes:process.memoryUsage().rss,storageWarning:storage.warning});
 const report={version:VERSION,id,observationSha256:o.sha,aiReportSha256:ai?.sha??null,policy:POLICY,...r};
 const body=JSON.stringify(report),digest=sha(body);
 need(Buffer.byteLength(body)<30000,'DISPATCH_REPORT_LIMIT');
 await db.query('INSERT INTO cj_l6_foreman_dispatch_shadows(id,report,report_sha256) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[id,body,digest]);
 const saved=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_l6_foreman_dispatch_shadows WHERE id=$1',[id]);
 need(saved.rowCount===1&&sha(saved.rows[0].report)===saved.rows[0].sha,'DISPATCH_READBACK');
 return {status:'DISPATCH_SHADOW_VERIFIED',reportSha256:saved.rows[0].sha,simulation:JSON.parse(saved.rows[0].report)};
}
