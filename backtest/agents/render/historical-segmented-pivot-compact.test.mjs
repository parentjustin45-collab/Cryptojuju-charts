import test from 'node:test';import assert from 'node:assert/strict';
import {createCompactPivotObserver,MAX_BARS} from './historical-segmented-pivot-compact.mjs';
import {classifySegmentPivots} from './historical-segmented-pivots.mjs';
import {CHANNELS} from './state-pivot-observer.mjs';
const step=900000,start=Date.UTC(2022,0,1);
function row(i){const p=100+15*Math.sin(i*Math.PI/8)+4*Math.sin(i*Math.PI/3.7);return {time:start+i*step,open:p,close:p+.2*Math.cos(i),high:p+.6,low:p-.6,volume:100+i%37};}
function events(i,b){return Object.fromEntries(CHANNELS.map((ch,j)=>[ch,i%(j+2)===0?[{time:b.time,side:(i+j)%3?'long':'short',tag:'a'},...(i%17===0?[{time:b.time,side:i%2?'short':'long',tag:'b'}]:[])]:[]]));}
test('compact counts equal existing global classifier on long data including ties and dual events',()=>{
 const n=12537,warmup=480,bars=[],all=Object.fromEntries(CHANNELS.map(ch=>[ch,[]])),o=createCompactPivotObserver({bars:n,warmup,intervalMs:step});
 for(let i=0;i<n;i++){const b=row(i),e=events(i,b);bars.push(b);o.consume(b,e);for(const ch of CHANNELS)all[ch].push(...e[ch]);}
 const a=o.finish(),z=classifySegmentPivots(bars,all,{warmup});
 for(const ch of CHANNELS)assert.deepEqual(a.channels[ch],z.channels[ch].counts,ch);
 assert.ok(Object.values(a.channels).some(x=>x.early>0&&x.late>0&&x.redundant>0));assert.ok(Object.values(a.channels).some(x=>x.missed>0));assert.equal(a.storage.maxPriceWindow,31);
});
test('compact observer supports 175296 candles without accumulating OHLC or label objects',()=>{
 const n=175296,o=createCompactPivotObserver({bars:n,intervalMs:step});
 for(let i=0;i<n;i++){const b=row(i);o.consume(b,events(i,b));}
 const a=o.finish();assert.equal(a.storage.typedArrayBytes,16*n);assert.ok(a.storage.typedArrayBytes<3*1024*1024);assert.ok(a.channels.vector.events>80000);assert.ok(a.channels.vector.pivots>0);assert.equal(a.noTrainingExport,true);
});
test('compact observer rejects incomplete, unexpected event cardinality and artificial gap',()=>{
 const o=createCompactPivotObserver({bars:600,intervalMs:step});assert.throws(()=>o.finish(),/INCOMPLETE/);
 const b=row(0),e=events(0,b);o.consume(b,e);assert.throws(()=>o.consume(row(2),events(2,row(2))),/ORDER/);
 const z=createCompactPivotObserver({bars:600,intervalMs:step});assert.throws(()=>z.consume(b,{...e,vector:[e.vector[0],e.vector[0],e.vector[0]]}),/CARDINALITY/);
 assert.throws(()=>createCompactPivotObserver({bars:MAX_BARS+1,intervalMs:step}),/SCOPE/);
});
