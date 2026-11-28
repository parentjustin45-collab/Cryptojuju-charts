import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {simulateAdmission,verifyObservation,verifyAi,runDispatchShadow} from './level6-foreman-dispatch-shadow.mjs';
import {recommend} from './level6-foreman.mjs';
import {buildForemanPacket,requestBody} from './level6-foreman-ai.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),now=Date.UTC(2026,10,29,0,16);
const queue=(id,due,priority)=>({id,present:true,enabled:true,total:Math.max(10,due),complete:0,pending:due,retry:0,blocked:0,exhausted:0,expiredRunning:0,due,priority});
function observation(overrides={}){
 const s={version:'CJ_L6_FOREMAN_SHADOW_V1',sample:{sampleMs:now-8*60000,rssBytes:100000000},pressure:{status:'NORMAL',cpuRatio:.03,memoryRatio:.2},storage:{ratio:.06,warning:false},queues:[queue('bitunix_expansion',1000,65),queue('binance_collection',9,65),queue('older_history',0,80),queue('adaptive_research',2,55),queue('individual_research',10,50)],budget:{dailyReserved:0,dailyLimit:4,monthlyReservedMicros:300000,monthlyBudgetMicros:5000000,availableReservations:4,status:'AVAILABLE'},validation:{completed:8,remaining:0,enabled:true},structured:{due:0,scope:'CORE_TIMEFRAMES_ONLY_OBSERVED',enabled:true},llm:{due:56},...overrides};
 return {...s,...recommend(s)};
}
function row(x){const report=JSON.stringify(x);return {report,sha:sha(report)};}
const step=task=>({task,reason_code:'READY_WORK',evidence_ids:['Q_'+task],rationale:'Collecte utile.'});
test('rehearsal limits admission to one bounded nonpaid task and executes nothing',()=>{
 const r=simulateAdmission(observation());assert.equal(r.mode,'DETERMINISTIC_REHEARSAL_NOT_AI');assert.equal(r.selected.task,'bitunix_expansion');assert.equal(r.selected.bounds.maxWindows,1);assert.equal(r.executedTasks,0);assert.equal(r.paidCalls,0);assert.equal(r.noScheduleChanges,true);
 assert.ok(r.decisions.some(x=>x.task==='llm_research'&&x.decision==='NOT_DISPATCHABLE_IN_SHADOW_V1'));
});
test('verified AI order may select a different ready task but cannot bypass current readiness',()=>{
 const ai={plan:{plan:[step('binance_collection'),step('bitunix_expansion')]}};
 const r=simulateAdmission(observation(),ai);assert.equal(r.mode,'VERIFIED_AI_PLAN_SHADOW');assert.equal(r.selected.task,'binance_collection');
 const o=observation();o.ranked=o.ranked.filter(x=>x.task!=='binance_collection');
 assert.equal(simulateAdmission(o,ai).selected.task,'bitunix_expansion');
 assert.equal(simulateAdmission(o,{plan:{plan:[step('binance_collection')]}}).selected,null);
});
test('guards deny admission under storage, high RSS, and unknown or caution pressure',()=>{
 for(const s of ['HIGH','UNKNOWN','CAUTION'])assert.equal(simulateAdmission(observation({pressure:{status:s}})).selected,null);
 assert.equal(simulateAdmission(observation(),null,{rssBytes:300*1048576}).selected,null);
 assert.equal(simulateAdmission(observation(),null,{storageWarning:true}).selected,null);
});
test('observation must match hash, original ranking and freshness',()=>{
 const o=row(observation());assert.equal(verifyObservation(o,now).mode,'OBSERVATION_ONLY');
 assert.throws(()=>verifyObservation({...o,sha:'0'.repeat(64)},now),/DISPATCH_OBSERVATION_SHA/);
 assert.throws(()=>verifyObservation(o,now+3600000),/DISPATCH_OBSERVATION_STALE/);
 const x=observation();x.ranked.reverse();assert.throws(()=>verifyObservation(row(x),now),/DISPATCH_OBSERVATION_DECISION/);
});
test('AI report must bind original observation, packet, request, UTC identity and valid plan',()=>{
 const source=row(observation()),created=now-7*60000,p=buildForemanPacket(source,[],created),packet=JSON.stringify(p),packet_sha=sha(packet),plan={summary:'Collecte prioritaire.',risk:'Respecter les limites.',plan:[step('binance_collection')]};
 const r={version:p.version,plan,packetSha256:packet_sha,requestSha256:sha(JSON.stringify(requestBody(p))),observationSha256:source.sha,status:'FOREMAN_RECOMMENDATION_ONLY',noDispatch:true,noScheduleChanges:true,noBudgetChanges:true,noPromotion:true,noTrading:true};
 const result=JSON.stringify(r),a={packet,packet_sha,result,result_sha:sha(result),parent_id:p.parentId,created_at:new Date(created)};
 assert.equal(verifyAi(a,source,now).plan.plan[0].task,'binance_collection');
 assert.throws(()=>verifyAi({...a,result_sha:'a'.repeat(64)},source,now),/DISPATCH_AI_SHA/);
 assert.throws(()=>verifyAi(a,source,now+7*3600000),/DISPATCH_AI_STALE/);
 const changed=JSON.stringify({...r,requestSha256:'b'.repeat(64)});
 assert.throws(()=>verifyAi({...a,result:changed,result_sha:sha(changed)},source,now),/DISPATCH_AI_POLICY/);
});
test('disabled simulation has no DB interaction',async()=>{
 assert.equal((await runDispatchShadow({query(){throw Error('unexpected')}},{env:{}})).status,'DISPATCH_SHADOW_DISABLED');
});
