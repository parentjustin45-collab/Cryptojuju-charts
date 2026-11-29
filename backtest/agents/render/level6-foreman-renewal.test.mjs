import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildCycleFeedback,approvalPolicy,inspectRenewal,renewalDispatchEnvironment} from './level6-foreman-renewal.mjs';
import {buildForemanPacket,validatePlan,requestBody} from './level6-foreman-ai.mjs';
import {chooseNext,VERSION as SEQ} from './level6-foreman-sequence.mjs';
import {VERSION as FIRST} from './level6-foreman-dispatch.mjs';
const h='a'.repeat(64),sha=x=>createHash('sha256').update(x).digest('hex'),d='2026-11-29',now=Date.parse('2026-11-30T00:08:00Z');
const tasks=['adaptive_research','bitunix_expansion','binance_collection'];
function fixture(){
 const ai={sha:h,plan:{plan:tasks.map(task=>({task,evidence_ids:['Q_'+task]}))}};
 const rows=[];
 for(const [i,task] of tasks.entries()){
  const m={version:i===0?FIRST:SEQ,aiSha256:h,utcDay:d,task,...(i?{ordinal:i+1,previousReportSha256:rows[i-1].sha}:{}),noPaidCalls:true,noPromotion:true,noTrading:true};
  const manifest=JSON.stringify(m),manifest_sha=sha(manifest);
  const outcome={status:'VERIFIED_ONE_UNIT',verifiedUnits:1,...(i?{sourceSha256:h,receiptReadback:true,bars:i*480}:{reportSha256:h,holdoutUsed:false,decision:'RETAIN_ORIGINAL_AND_ARCHIVE_COUNTEREVIDENCE'})};
  const report=JSON.stringify({...m,manifestSha256:manifest_sha,outcome,workerInvoked:true,executedTasks:1,paidCalls:0});
  rows.push({ordinal:i+1,manifest,manifest_sha,report,sha:sha(report),status:'VERIFIED_ONE_UNIT',finished_at:new Date(Date.parse(d+'T01:00:00Z')+i*60000)});
 }
 return {ai,rows,feedback:buildCycleFeedback(ai,rows,d)};
}
test('completed seed chain feedback is verified and excludes validation outcomes',()=>{
 const {ai,rows,feedback}=fixture();assert.equal(feedback.missions.length,3);assert.equal(feedback.missions[1].verifiedBars,480);assert.equal(feedback.noValidationOutcomeExport,true);
 assert.throws(()=>buildCycleFeedback(ai,rows.slice(0,2),d),/RENEWAL_INCOMPLETE_SEED/);
 assert.throws(()=>buildCycleFeedback(ai,[rows[0],{...rows[1],sha:h},rows[2]],d),/SEQUENCE_PRIOR_SHA/);
 assert.throws(()=>buildCycleFeedback(ai,[rows[0],rows[2],rows[1]],d),/RENEWAL_SEED_SCOPE/);
});
test('approval cannot widen scope or use mismatched feedback',()=>{
 const {feedback}=fixture(),p={evidence:[feedback],allowedRecommendations:tasks.map(task=>({task}))};
 const ai={sha:'b'.repeat(64),plan:{plan:tasks.map(task=>({task,evidence_ids:['R1']}))}};
 assert.equal(approvalPolicy(ai,p,feedback).maxMissions,3);
 assert.throws(()=>approvalPolicy(ai,{...p,evidence:[]},feedback),/RENEWAL_FEEDBACK_MISMATCH/);
 assert.throws(()=>approvalPolicy(ai,{...p,allowedRecommendations:[{task:'llm_research'}]},feedback),/RENEWAL_TASK_SCOPE/);
 assert.throws(()=>approvalPolicy({...ai,plan:{plan:[{task:'adaptive_research',evidence_ids:['Q_adaptive_research']}]}},p,feedback),/RENEWAL_TASK_SCOPE/);
});
test('renewed packet carries feedback, excludes nonpilot work, requires reference to R1',()=>{
 const {feedback}=fixture(),queue=id=>({id,present:true,enabled:true,total:5,complete:1,pending:4,retry:0,blocked:0,exhausted:0,expiredRunning:0,due:4});
 const x={version:'CJ_L6_FOREMAN_SHADOW_V1',mode:'OBSERVATION_ONLY',executedTasks:0,noScheduleChanges:true,noBudgetChanges:true,noTrading:true,noPromotion:true,sample:{sampleMs:now,rssBytes:100000000},pressure:{status:'NORMAL'},storage:{ratio:.08,warning:false},queues:[...tasks,'older_history','individual_research'].map(queue),budget:{dailyReserved:0,dailyLimit:4,monthlyReservedMicros:500000,monthlyBudgetMicros:5000000,availableReservations:4,status:'AVAILABLE'},validation:{completed:8,remaining:0,enabled:true},structured:{due:2,scope:'CORE',enabled:true},llm:{due:2}};
 const row={report:JSON.stringify(x),sha:sha(JSON.stringify(x))};const p=buildForemanPacket(row,[],now,feedback),old=buildForemanPacket(row,[],now);
 assert.equal(p.allowedRecommendations.length,3);assert.ok(p.evidence.some(e=>e.id==='R1'));assert.ok(!old.evidence.some(e=>e.id==='R1'));assert.notEqual(requestBody(p).input[0].content,requestBody(old).input[0].content);
 const step={task:'adaptive_research',reason_code:'READY_WORK',evidence_ids:['Q_adaptive_research'],rationale:'Travail prêt.'},plan={summary:'Plan renouvelé.',risk:'Limites conservées.',plan:[step]};
 assert.throws(()=>validatePlan(plan,p),/FOREMAN_RENEWAL_PLAN_SCOPE/);
 assert.equal(validatePlan({...plan,plan:[{...step,evidence_ids:[...step.evidence_ids,'R1']}]},p).plan.length,1);
});
test('sequence permits adaptive in later position but retains one-case restriction',()=>{
 const ordered=['binance_collection','adaptive_research','bitunix_expansion'],ai={plan:{plan:ordered.map(task=>({task}))}},obs={sample:{sampleMs:2000},pressure:{status:'NORMAL'},storage:{warning:false},ranked:ordered.map(task=>({task,pending:2}))};
 const x=chooseNext({ai,obs,prior:[{ordinal:1,task:ordered[0],finished:1000}],live:{status:'NORMAL',rssBytes:100000000},storage:{warning:false},env:{CJ_ADAPTIVE_RESEARCH_ENABLED:'1'}});
 assert.equal(x.task,'adaptive_research');assert.deepEqual(x.bounds,{dispatchOnly:true,maxCases:1});
});
test('renewal disabled by default, no DB access or implicit authorization',async()=>{
 const db={query(){throw Error('unexpected DB')}},env={};
 assert.equal((await inspectRenewal(db,{env})).status,'RENEWAL_LOCKED');
 assert.equal((await renewalDispatchEnvironment(db,{env})).status,'RENEWAL_NOT_ENABLED');
});
