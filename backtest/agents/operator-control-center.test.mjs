import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {operatorSnapshot,renderOperatorHtml} from './operator-control-center.mjs';
const time='2026-11-30T17:18:20.000Z',now=Date.parse(time)+1000;
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
function fixture(){
 const queues=['bitunix_expansion','binance_collection','older_history','individual_research','adaptive_research'].map(id=>({id,present:true,enabled:true,total:10,complete:7,pending:2,retry:1,blocked:0,expiredRunning:0,exhausted:0,due:3,privateData:'DO_NOT_EXPORT'}));
 const body={version:'CJ_L6_FOREMAN_SHADOW_V1',slot:'2026-11-30T17:15:00.000Z',sample:{sampleMs:Date.parse(time)-2000,instance:'DO_NOT_EXPORT'},pressure:{status:'NORMAL',cpuRatio:.1,memoryRatio:.3},storage:{dbBytes:1000,configuredBudgetBytes:10000,thresholdBytes:7000,warning:false},queues,budget:{dailyReserved:4,dailyLimit:4,monthlyReservedMicros:700000,monthlyBudgetMicros:5000000,availableReservations:0,status:'BUDGET_LIMIT'},mode:'OBSERVATION_ONLY',executedTasks:0,noScheduleChanges:true,noBudgetChanges:true,noPromotion:true,noTrading:true,privateData:'DO_NOT_EXPORT'};
 return {foreman:{status:'FOREMAN_OBSERVATION_VERIFIED',reportSha256:hash(body),...body,paidCalls:0},foremanObservedAt:time,auditObservedAt:time,audit:{scope:'BINANCE_FROZEN_AND_BITUNIX_ORIGINAL_COHORT_ONLY',planHash:'b'.repeat(64),totalUnits:10,pending:3,review:0,counts:[{kind:'BINANCE',status:'VERIFIED',units:7,target_bars:700,verified_bars:700,excluded_bars:0},{kind:'BITUNIX_OLDER',status:'PENDING',units:3,target_bars:300,verified_bars:0,excluded_bars:0}],examples:[{secret:'DO_NOT_EXPORT'}]}};
}
test('existing report SHA checked, audit reconciled, projection excludes raw/private fields',()=>{
 const x=operatorSnapshot(fixture(),{now});assert.equal(x.audit.verified,7);assert.equal(x.queues.length,5);assert.equal(x.live,false);assert.equal(x.freshness,'RECENT_SNAPSHOT');assert.ok(!JSON.stringify(x).includes('DO_NOT_EXPORT'));const html=renderOperatorHtml(x);assert.match(html,/pas un moniteur en direct/);assert.match(html,/Content-Security-Policy/);assert.ok(!html.includes('DO_NOT_EXPORT'));
});
test('reject modified hash, invalid audit counts, future times; label stale observations',()=>{
 const f=fixture();f.foreman.queues[0].complete=6;assert.throws(()=>operatorSnapshot(f,{now}),/FOREMAN_INTEGRITY/);
 const a=fixture();a.audit.pending=2;assert.throws(()=>operatorSnapshot(a,{now}),/AUDIT_RECONCILE/);
 assert.throws(()=>operatorSnapshot(fixture(),{now:now-2000}),/OBSERVATION_FUTURE/);
 const x=operatorSnapshot(fixture(),{now:now+21*60000});assert.equal(x.freshness,'STALE');assert.match(renderOperatorHtml(x),/Observation ancienne/);
});
test('missing audit stays unknown; no fabricated counts',()=>{const f=fixture();f.audit=null;const x=operatorSnapshot(f,{now});assert.equal(x.audit,null);assert.match(renderOperatorHtml(x),/Aucun rapport audit fourni/);});
