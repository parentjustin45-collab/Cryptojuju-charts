import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createExperimentalStream,selfTest} from './experimental-generation-v5.mjs';
import {createFrozenStream,createTradeStream} from './streaming-frozen.mjs';
import {PROTOCOL,simulate} from './prospective-validation.mjs';

const policy=selfTest();
const keys=['vector|v5','momentum|v5','speed|v5','cipher|v5','frank_divergence|v5','frank_cross|original'];
const digest=rows=>createHash('sha256').update(rows.map(e=>JSON.stringify(e)+'\n').join('')).digest('hex');
function fixture(intervalMs,seed,n=2400){
 let x=seed>>>0,prev=100;
 const rnd=()=>{x=(Math.imul(x,1664525)+1013904223)>>>0;return x/4294967296;};
 return Array.from({length:n},(_,i)=>{
  const open=prev,drift=.003*Math.sin(i/42)+.008*Math.sin(i/9),shock=(rnd()-.5)*.028;
  const close=open*(1+drift+shock),high=Math.max(open,close)*(1+.003+rnd()*.012),low=Math.min(open,close)*(1-.003-rnd()*.012);
  const volume=100+Math.floor(rnd()*900)+(i%11===0?2200:0)+(i%17===0?3500:0);
  prev=close;return {time:intervalMs*(100000+i),open,high,low,close,volume};
 });
}
function run(bars,config,pageSize){
 const v=createExperimentalStream(config),f=createFrozenStream(config),events=Object.fromEntries(keys.map(k=>[k,[]])),alerts={'cipher|v5':[],'frank_divergence|v5':[]};
 const out=[];let lastVector=null;const expected={'cipher|v5':[],'frank_divergence|v5':[],'frank_cross|original':[]};
 for(let j=0;j<bars.length;j+=pageSize)for(const b of bars.slice(j,j+pageSize)){
  const baseline=f.consume(b),r=v.consume(b);out.push(r);
  assert.deepEqual(Object.keys(r.events),keys);
  for(const k of keys){
   for(const e of r.events[k])assert.equal(e.time,b.time);
   events[k].push(...r.events[k]);
  }
  for(const [k,ch] of [['cipher|v5','cipher'],['frank_divergence|v5','frank_divergence'],['frank_cross|original','frank_cross']]){
   assert.deepEqual(r.events[k],baseline[ch+'|original']);expected[k].push(...baseline[ch+'|original']);
  }
  for(const [k,source] of [['cipher|v5','cipher|v3'],['frank_divergence|v5','frank_divergence|v3']]){
   const e=baseline[source].filter(e=>e.tag==='cipher_prealert'||e.tag.startsWith('prealert_'));
   assert.deepEqual(r.alerts[k],e);alerts[k].push(...e);
   assert.ok(r.events[k].every(e=>!e.tag.includes('prealert')));
  }
  for(const e of r.events['speed|v5'])assert.ok(baseline['speed|original'].some(x=>JSON.stringify(x)===JSON.stringify(e)));
  for(const e of baseline['momentum|original'])assert.ok(r.events['momentum|v5'].some(x=>JSON.stringify(x)===JSON.stringify(e)));
  for(const e of r.events['vector|v5']){assert.notEqual(e.side,lastVector);lastVector=e.side;}
 }
 const source=f.finish(),result=v.finish();
 assert.deepEqual(result.source,source);
 for(const [k,ch] of [['cipher|v5','cipher'],['frank_divergence|v5','frank_divergence'],['frank_cross|original','frank_cross']])assert.equal(digest(events[k]),source.eventSha256[ch+'|original']);
 return {out,events,alerts,source};
}
const summary=[];
for(const [tf,intervalMs,seed] of [['1d',86400000,11],['4h',14400000,22],['1h',3600000,33],['30m',1800000,44],['15m',900000,55]]){
 const bars=fixture(intervalMs,seed),config={priceStep:.001,intervalMs};
 const a=run(bars,config,113),b=run(bars,config,480);
 assert.deepEqual(a,b);
 for(const n of [481,1001,1807])assert.deepEqual(run(bars.slice(0,n),config,73).out,a.out.slice(0,n));
 const sims=[];
 for(const k of keys)for(const cost of PROTOCOL.costs){
  const sim=createTradeStream({startIndex:480,cost});
  bars.forEach((bar,i)=>sim.consume(bar,a.out[i].events[k]));
  const streamed=sim.finish(),batch=simulate(bars,a.events[k],{startIndex:480,cost});
  assert.deepEqual(streamed,batch);
  sims.push({key:k,cost:cost.id,trades:streamed.trades});
 }
 const counts=Object.fromEntries(keys.map(k=>[k,a.events[k].length]));
 assert.ok(Object.values(counts).every(n=>n>0),'fixture must exercise every confirmed channel');
 assert.ok(Object.values(a.alerts).every(x=>x.length>0),'fixture must exercise both alert channels');
 summary.push({tf,bars:bars.length,counts,alerts:Object.fromEntries(Object.entries(a.alerts).map(([k,v])=>[k,v.length])),simulationChecks:sims.length,prefixChecks:3,pageParity:true});
}
const config={priceStep:.001,intervalMs:900000},bar=fixture(config.intervalMs,3,3);
const stream=createExperimentalStream(config);stream.consume(bar[0]);assert.throws(()=>stream.consume(bar[0]),/BAD_OR_NONCONTIGUOUS_BAR/);
const gap=createExperimentalStream(config);gap.consume(bar[0]);assert.throws(()=>gap.consume(bar[2]),/BAD_OR_NONCONTIGUOUS_BAR/);
console.log(JSON.stringify({status:'V5_INTEGRATION_SYNTHETIC_PASS',policy,summary,totalFixtureBars:12000,simulationChecks:90,prefixChecks:15,noMarketData:true,noProductionChanges:true}));
