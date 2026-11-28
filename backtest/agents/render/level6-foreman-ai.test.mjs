import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildForemanPacket,dailyParent,requestBody,validatePlan,runForemanAi} from './level6-foreman-ai.mjs';
const now=Date.UTC(2026,10,29,0,9);
const sha=x=>createHash('sha256').update(x).digest('hex');
const queue=(id,due=0,retry=0)=>({id,present:true,enabled:true,total:10,complete:0,pending:due,retry,blocked:0,exhausted:0,expiredRunning:0,due});
function observation(overrides={}){
 const x={version:'CJ_L6_FOREMAN_SHADOW_V1',mode:'OBSERVATION_ONLY',executedTasks:0,noScheduleChanges:true,noBudgetChanges:true,noTrading:true,noPromotion:true,sample:{sampleMs:now-60000,rssBytes:100000000},pressure:{status:'NORMAL',cpuRatio:.03,memoryRatio:.2},storage:{ratio:.06,warning:false},queues:[queue('bitunix_expansion',10),queue('binance_collection',9),queue('older_history',0,3),queue('adaptive_research',2),queue('individual_research',10)],budget:{dailyReserved:0,dailyLimit:4,monthlyReservedMicros:300000,monthlyBudgetMicros:5000000,availableReservations:4,status:'AVAILABLE'},validation:{completed:8,remaining:0,enabled:true},structured:{due:0,scope:'CORE_TIMEFRAMES_ONLY_OBSERVED',enabled:true},llm:{due:56},...overrides};
 const report=JSON.stringify(x);return {report,sha:sha(report)};
}
const plan=(task='bitunix_expansion',id='Q_bitunix_expansion')=>({summary:'Priorité à la collecte.',risk:'Vérifier les données.',plan:[{task,reason_code:'READY_WORK',evidence_ids:[id],rationale:'Données nécessaires aux prochaines recherches.'}]});
test('daily identity does not change within UTC day, packet exports only safe aggregate evidence',()=>{
 assert.equal(dailyParent(now),dailyParent(now+3600000));assert.notEqual(dailyParent(now),dailyParent(now+86400000));
 const p=buildForemanPacket(observation(),[],now);
 assert.equal(p.channel,'foreman');assert.ok(p.allowedRecommendations.some(x=>x.task==='llm_research'));assert.ok(!p.allowedRecommendations.some(x=>x.task==='frozen_validation'));
 const body=requestBody(p);assert.equal(body.store,false);assert.equal(body.tools,undefined);assert.ok(Buffer.byteLength(JSON.stringify(body))<16000);
 assert.ok(p.evidence.find(x=>x.id==='E3').noOutcomeExport);
});
test('one remaining reservation belongs to foreman, not an additional paid recommendation',()=>{
 const p=buildForemanPacket(observation({budget:{dailyReserved:3,dailyLimit:4,availableReservations:1,status:'AVAILABLE'}}),[],now);
 assert.ok(!p.allowedRecommendations.some(x=>x.task==='llm_research'));assert.ok(p.allowedRecommendations.some(x=>x.task==='wait_budget'));
});
test('unknown pressure or storage warning restrict recommendations, stale or tampered observation rejected',()=>{
 const p=buildForemanPacket(observation({pressure:{status:'UNKNOWN',cpuRatio:null,memoryRatio:.2}}),[],now);
 assert.ok(p.allowedRecommendations.some(x=>x.task==='verify_resources'));assert.ok(!p.allowedRecommendations.some(x=>x.task==='bitunix_expansion'));
 assert.throws(()=>buildForemanPacket(observation(),[],now+3600000),/FOREMAN_OBSERVATION_STALE/);
 assert.throws(()=>buildForemanPacket({...observation(),sha:'a'.repeat(64)},[],now),/FOREMAN_OBSERVATION_SHA/);
});
test('strict recommendation allowlist, required evidence and deduplication',()=>{
 const p=buildForemanPacket(observation(),[],now);assert.deepEqual(validatePlan(plan(),p),plan());
 assert.throws(()=>validatePlan(plan('deploy_main'),p),/FOREMAN_PLAN_TASK/);
 assert.throws(()=>validatePlan(plan('bitunix_expansion','E1'),p),/FOREMAN_PLAN_EVIDENCE/);
 assert.throws(()=>validatePlan(plan('frozen_validation','E3'),p),/FOREMAN_PLAN_TASK/);
 const a=plan();a.plan.push(a.plan[0]);assert.throws(()=>validatePlan(a,p),/FOREMAN_PLAN_TASK/);
});
test('disabled or unconfigured foreman cannot touch DB or call model',async()=>{
 const db={query(){throw Error('UNEXPECTED_DB')}};const fetchImpl=()=>{throw Error('UNEXPECTED_FETCH')};
 assert.equal((await runForemanAi(db,{env:{},now,fetchImpl})).status,'FOREMAN_AI_DISABLED');
 assert.equal((await runForemanAi(db,{env:{CJ_L6_FOREMAN_AI_ENABLED:'1'},now,fetchImpl})).paidCalls,0);
});
