import test from 'node:test';
import assert from 'node:assert/strict';
import {freezeSpec,evaluateFrozen,decision,regimeAt} from './level6-validation.mjs';
import {RULES} from './autonomous-rule-candidates.mjs';
const spec={kind:'indicator',symbol:'1000PEPEUSDT',timeframe:'4h',channel:'cipher',threshold:RULES.cipher.anchor,trainingSha:'a'.repeat(64),sourceSha:'b'.repeat(64),priceStep:.1,dataset:'historical_holdout'};
const bars=Array.from({length:730},(_,i)=>{const open=100+Math.sin(i/7)*10+i*.03,close=open+Math.sin(i/3)*2;return {time:1700000000000+i*14400000,open,close,high:Math.max(open,close)+1,low:Math.min(open,close)-1,volume:100+(i%17)*10};});
test('frozen candidate identity binds threshold, dataset and provenance',()=>{
 const f=freezeSpec(spec);assert.equal(f.id,freezeSpec({...spec}).id);
 assert.notEqual(f.id,freezeSpec({...spec,dataset:'older_reserved'}).id);
 assert.throws(()=>freezeSpec({...spec,threshold:.123}),/FREEZE_INDICATOR/);
 assert.throws(()=>evaluateFrozen(bars,510,730,{...f,spec:{...spec,sourceSha:'c'.repeat(64)}}),/VALIDATION_BOUNDARY/);
});
test('holdout score uses warmup history but no learning-window outcomes; regime counts reconcile',()=>{
 const r=evaluateFrozen(bars,510,730,freezeSpec(spec));
 assert.equal(r.evaluationBars,220);assert.equal(r.warmupBars,510);assert.equal(r.validationStart,bars[510].time);
 assert.equal(r.folds[0].startTime,bars[510].time);assert.equal(r.folds.at(-1).endTime,bars[729].time);
 assert.equal(r.noTrainingFeedback,true);assert.equal(r.independentProspective,false);
 for(const k of ['baseline','candidate'])assert.equal(Object.values(r.regimes[k]).reduce((s,x)=>s+x.samples,0),r[k].samples);
 assert.throws(()=>evaluateFrozen(bars,510,729,freezeSpec(spec)),/VALIDATION_BOUNDARY/);
});
test('review requires sample size, positive net result, coverage retention and two favorable folds',()=>{
 const base={eligible:100,matched:40,precision:.4,meanNet20Bps:10},candidate={eligible:60,matched:30,precision:.5,meanNet20Bps:20};
 assert.equal(decision(base,candidate,2),'REVIEW_ONLY_REQUIRES_FRESH_PROSPECTIVE');
 assert.equal(decision(base,{...candidate,eligible:29},3),'INSUFFICIENT_SAMPLE');
 assert.equal(decision(base,{...candidate,meanNet20Bps:-1},3),'REJECT_FROZEN_CANDIDATE_ON_THIS_DATASET');
 assert.equal(decision(base,{...candidate,matched:19},3),'REJECT_FROZEN_CANDIDATE_ON_THIS_DATASET');
 assert.equal(decision(base,candidate,1),'REJECT_FROZEN_CANDIDATE_ON_THIS_DATASET');
});
test('regime at signal is causal and no future bar can change it',()=>{
 assert.equal(regimeAt(bars,10),'warmup');assert.equal(regimeAt(bars,100),regimeAt(bars.slice(0,101),100));
});
