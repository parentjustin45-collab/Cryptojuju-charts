import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chooseNext,verifiedPrior,runForemanSequence,VERSION} from './level6-foreman-sequence.mjs';
import {VERSION as FIRST_VERSION} from './level6-foreman-dispatch.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),h='a'.repeat(64);
function fixture(){
 const ai={sha:h,plan:{plan:['adaptive_research','bitunix_expansion','binance_collection'].map(task=>({task}))}};
 const obs={sample:{sampleMs:2000},pressure:{status:'NORMAL'},storage:{warning:false},ranked:ai.plan.plan.map(x=>({...x,pending:3}))};
 const prior=[{ordinal:1,task:'adaptive_research',finished:1000,sha:h}];
 const live={status:'NORMAL',rssBytes:100000000},storage={warning:false},env={CJ_L6_EXPANSION_ENABLED:'1',CJ_BINANCE_ARCHIVES_ENABLED:'1'};
 return {ai,obs,prior,live,storage,env};
}
test('strict approved plan order, then maximum three missions',()=>{
 const f=fixture();let r=chooseNext(f);assert.equal(r.task,'bitunix_expansion');assert.equal(r.ordinal,2);assert.deepEqual(r.bounds,{limit:1,elapsedBudgetMs:45000});
 f.prior.push({ordinal:2,task:r.task,finished:1500,sha:h});r=chooseNext(f);assert.equal(r.task,'binance_collection');assert.equal(r.ordinal,3);
 f.prior.push({ordinal:3,task:r.task,finished:1900,sha:h});assert.equal(chooseNext(f).status,'SEQUENCE_COMPLETE');
});
test('no new task without post-result observation and normal resources',()=>{
 const f=fixture();assert.equal(chooseNext({...f,obs:{...f.obs,sample:{sampleMs:1000}}}).status,'SEQUENCE_AWAITING_FRESH_OBSERVATION');
 assert.equal(chooseNext({...f,live:{status:'UNKNOWN',rssBytes:100}}).status,'SEQUENCE_RESOURCE_GUARD');
 assert.equal(chooseNext({...f,live:{status:'NORMAL'}}).status,'SEQUENCE_RESOURCE_GUARD');
 assert.equal(chooseNext({...f,storage:{warning:true}}).status,'SEQUENCE_RESOURCE_GUARD');
});
test('missing or disabled priority does not permit silent substitution',()=>{
 const f=fixture();assert.equal(chooseNext({...f,env:{...f.env,CJ_L6_EXPANSION_ENABLED:'0'}}).status,'SEQUENCE_WORKER_DISABLED');
 assert.equal(chooseNext({...f,obs:{...f.obs,ranked:f.obs.ranked.filter(x=>x.task!=='bitunix_expansion')}}).status,'SEQUENCE_PRIORITY_NOT_READY');
 assert.throws(()=>chooseNext({...f,prior:[{ordinal:1,task:'binance_collection',finished:1000}]}),/SEQUENCE_ORDER/);
});
test('verified predecessor must bind manifest, AI, result and scope',()=>{
 const m={version:FIRST_VERSION,aiSha256:h,task:'adaptive_research',noPaidCalls:true,noPromotion:true,noTrading:true};
 const manifest=JSON.stringify(m),manifest_sha=sha(manifest),r={...m,manifestSha256:manifest_sha,outcome:{status:'VERIFIED_ONE_UNIT',verifiedUnits:1,reportSha256:h,holdoutUsed:false},workerInvoked:true,executedTasks:1,paidCalls:0};
 const report=JSON.stringify(r),row={manifest,manifest_sha,report,sha:sha(report),status:'VERIFIED_ONE_UNIT',finished_at:new Date(1000)};
 assert.equal(verifiedPrior(row,h,true).ordinal,1);assert.throws(()=>verifiedPrior({...row,sha:h},h,true),/SEQUENCE_PRIOR_SHA/);
 const altered=JSON.stringify({...r,outcome:{...r.outcome,holdoutUsed:true}});assert.throws(()=>verifiedPrior({...row,report:altered,sha:sha(altered)},h,true),/SEQUENCE_FIRST_SCOPE/);
});
test('default locked without any database access',async()=>{const r=await runForemanSequence({query(){throw Error('unexpected DB')}},{env:{}});assert.equal(r.status,'SEQUENCE_LOCKED');assert.equal(r.executedTasks,0);});
