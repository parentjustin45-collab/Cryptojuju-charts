import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchHourlyVerifiedWindow} from '../hourly-bitunix-recovery.mjs';
import {fetchBitunixDataPilot} from '../bitunix-data-pilot.mjs';
import {validateHistoricalSource} from './historical-library.mjs';
const step=3600000,start=Date.UTC(2024,4,13,11),end=start+480*step;
function rows(){
 const a=Array.from({length:492},(_,i)=>({time:start+(i-12)*step,open:10,high:11,low:9,close:10,volume:1}));
 for(const offset of [-3,-2]){const x=a.find(x=>x.time===start+offset*step);x.low=10.1;x.close=10.2;const y=a.find(y=>y.time===x.time+step);y.open=10.2;}
 // second candle must have an open-only anomaly too
 const x=a.find(x=>x.time===start-2*step);x.low=10.3;x.close=10.4;a.find(x=>x.time===start-step).open=10.4;
 return a;
}
async function run(source,allowAnchorChain=true,mutate=()=>{}){
 const calls=[];
 const z=await fetchHourlyVerifiedWindow({symbol:'1000PEPEUSDT',timeframe:'1h',closedBars:480,historicalEndExclusiveMs:end,nowMs:end+60000},{allowAnchorChain,now:()=>end+60000,fetchWindow:async o=>{
 calls.push(o.anchorBars);const data=source.map(x=>({...x}));mutate(data,calls.length);
 return fetchBitunixDataPilot({...o,retries:0,fetchPage:async({startTime,endTime})=>data.filter(x=>x.time>=startTime&&x.time<endTime)});
 }});
 return {z,calls};
}
test('consecutive anchor-only anomalies get real predecessor, exact unchanged study window and two-read proof',async()=>{
 const {z,calls}=await run(rows());assert.deepEqual(calls,[3,4,4]);assert.equal(z.readback.status,'STABLE_TWO_READS');assert.equal(z.recovered,true);
 const v=validateHistoricalSource(z.first,z.readback);assert.equal(v.rows.length,480);assert.equal(v.startMs,start);assert.equal(v.endMs,end);
 assert.equal(z.first.provenance.anchorBars,4);assert.equal(z.first.quality.unresolved,0);
});
test('default policy still blocks the unresolved chain',async()=>{const {z,calls}=await run(rows(),false);assert.deepEqual(calls,[3]);assert.equal(z.readback.status,'BLOCKED');});
test('missing data, invalid close, or changed overlap still blocked',async()=>{
 const missing=rows().filter(x=>x.time!==start+step);assert.equal((await run(missing)).z.readback.status,'BLOCKED');
 const invalid=rows();invalid.find(x=>x.time===start+step).close=20;assert.equal((await run(invalid)).z.readback.status,'BLOCKED');
 const changed=await run(rows(),true,(data,n)=>{if(n===2)data.find(x=>x.time===start).volume++;});assert.equal(changed.z.readback.reason,'ANCHOR_EXTENSION_CHANGED_OR_MISSING_RAW_ROWS');
});
