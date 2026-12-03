import test from 'node:test';
import assert from 'node:assert/strict';
import {budgetState,resourceSample,resourcePressure,recommend} from './level6-foreman.mjs';
const MiB=1048576;
const sample={instance:'one',sampleMs:60000,rssBytes:100*MiB,memoryBytes:200*MiB,memoryLimitBytes:512*MiB,cpuUsageMicros:9000000,cpuQuotaCores:.5,counterSource:'cgroup_v2'};
const prev={...sample,sampleMs:0,cpuUsageMicros:0};
test('CPU normalized to quota, memory pressure and missing/reset metrics stay explicit',()=>{
 const p=resourcePressure(sample,prev);assert.equal(p.cpuRatio,.3);assert.equal(p.status,'NORMAL');
 assert.equal(resourcePressure({...sample,rssBytes:360*MiB},prev).status,'HIGH');
 assert.equal(resourcePressure({...sample,memoryBytes:400*MiB},prev).status,'CAUTION');
 assert.equal(resourcePressure({...sample,instance:'two'},prev).cpuRatio,null);
 assert.equal(resourcePressure({...sample,memoryBytes:null},null).status,'UNKNOWN');
});
test('cgroup sample uses real counters and does not invent unavailable limits',async()=>{
 const data={'/sys/fs/cgroup/memory.current':'200000000','/sys/fs/cgroup/memory.max':'536870912','/sys/fs/cgroup/cpu.max':'50000 100000','/sys/fs/cgroup/cpu.stat':'usage_usec 9000000\nuser_usec 8000000'};
 const read=async p=>{if(!(p in data))throw Error('missing');return data[p]};
 const s=await resourceSample(read,60000);assert.equal(s.cpuQuotaCores,.5);assert.equal(s.memoryLimitBytes,536870912);assert.equal(s.cpuUsageMicros,9000000);
 const missing=await resourceSample(async()=>{throw Error('missing')});assert.equal(missing.cpuQuotaCores,null);assert.equal(missing.memoryLimitBytes,null);
});
test('budget observes exact reservation guard, never increases caps',()=>{
 assert.equal(budgetState({daily:4,monthly:200000,budgetMicros:5000000,configured:true}).availableReservations,0);
 assert.equal(budgetState({daily:1,monthly:4960000,budgetMicros:5000000,configured:true}).status,'BUDGET_LIMIT');
 assert.equal(budgetState({daily:1,monthly:200000,budgetMicros:5000000,configured:true}).availableReservations,3);
 assert.equal(budgetState({daily:0,monthly:0,budgetMicros:5000000,configured:false}).availableReservations,0);
});
const base={queues:[{id:'binance_collection',enabled:true,present:true,priority:65,due:1000,retry:4,blocked:0,exhausted:0,expiredRunning:0},{id:'older_history',enabled:true,present:true,priority:80,due:0,retry:3,blocked:0,exhausted:3,expiredRunning:0}],pressure:{status:'NORMAL'},storage:{warning:false},budget:{status:'BUDGET_LIMIT'},validation:{enabled:true,remaining:3},structured:{enabled:true,due:1},llm:{due:5}};
test('prioritize ready validation, structured work, collection and blocked diagnostics; no paid call when capped',()=>{
 const r=recommend(base);assert.equal(r.ranked[0].task,'structured_execution');assert.equal(r.ranked[1].task,'frozen_validation');
 assert.ok(r.alerts.some(a=>a.task==='older_history'&&a.reason==='BLOCKED_OR_EXPIRED_WORK'));
 assert.ok(r.alerts.some(a=>a.reason==='BUDGET_LIMIT'));assert.ok(!r.ranked.some(a=>a.task==='llm_research'));
 assert.equal(r.executedTasks,0);assert.equal(r.noScheduleChanges,true);
 assert.ok(recommend({...base,budget:{status:'AVAILABLE'}}).ranked.some(a=>a.task==='llm_research'));
});
test('guard precedence and missing telemetry prevent active recommendations',()=>{
 assert.equal(recommend({...base,storage:{warning:true},pressure:{status:'HIGH'}}).recommendation,'PAUSE_NEW_WRITES');
 assert.equal(recommend({...base,pressure:{status:'HIGH'}}).recommendation,'DEFER_HEAVY_WORK');
 assert.equal(recommend({...base,pressure:{status:'UNKNOWN'}}).recommendation,'VERIFY_RESOURCE_METRICS');
 assert.equal(recommend({...base,pressure:{status:'CAUTION'}}).recommendation,'PREFER_BOUNDED_WORK');
});

test('catch-up and steady share exact daily, monthly and cumulative credit guard',()=>{const b={daily:4,monthly:600000,budgetMicros:10000000,configured:true,catchupReserved:200000,llmDue:135};assert.equal(budgetState(b).dailyLimit,12);assert.equal(budgetState(b).availableReservations,8);assert.equal(budgetState({...b,llmDue:0}).dailyLimit,8);assert.equal(budgetState({...b,daily:12}).availableReservations,0);assert.equal(budgetState({...b,monthly:9960000}).availableReservations,0);assert.equal(budgetState({...b,catchupReserved:8000000,monthly:0,daily:0}).availableReservations,0);assert.equal(budgetState({...b,catchupReserved:7950000}).availableReservations,1);});
