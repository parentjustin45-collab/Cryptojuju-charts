import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {replayManifestSegment,runAuditedSegmentStream,MAX_PIVOT_BUFFER} from './historical-segmented-stream.mjs';
import {VERSION as INPUT} from './historical-segmented-input.mjs';
import {createFrozenEvaluation,KEYS} from './streaming-frozen.mjs';
import {PROTOCOL} from './prospective-validation.mjs';
import {classifySegmentPivots} from './historical-segmented-pivots.mjs';
import {CHANNELS} from './streaming-originals.mjs';
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex'),start=Date.UTC(2022,0,1),step=900000;
function fixture(n=1800,exchange='BITUNIX'){
 let close=100,seed=1234;
 const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const a=Array.from({length:n+700},(_,i)=>{const open=close;close=Math.max(10,open*(1+(rand()-.5)*.04));return {time:start+(i>=n?i+1:i)*step,open,close,high:Math.max(open,close)+.05,low:Math.min(open,close)-.05,volume:i%17===0?2000:50+rand()*250};});
 const parts=[a.slice(0,n),a.slice(n)],symbol='BTCUSDT',timeframe='15m';
 const fp=b=>sha([...(exchange==='BINANCE_UM'?[exchange]:[]),symbol,timeframe,b.time,b.open,b.high,b.low,b.close,b.volume]);
 const segments=parts.map(p=>{const h=createHash('sha256');for(const b of p)h.update(fp(b)+'\n');return {startMs:p[0].time,endMs:p.at(-1).time+step,bars:p.length,sequenceSha256:h.digest('hex')};});
 const body={protocol:INPUT,status:'AUDITED_SEGMENT_MANIFEST_VERIFIED',exchange,symbol,timeframe,intervalMs:step,startMs:start,endMs:a.at(-1).time+step,targetBars:a.length+1,verifiedBars:a.length,excludedBars:1,segments,gaps:[{time:start+n*step,anomalyId:'a'.repeat(64)}],auditPlanSha256:'b'.repeat(64),noSyntheticBars:true,noCrossGapReplay:true,noTrading:true,noPromotion:true};
 return {m:{...body,manifestSha256:sha(body)},parts,a,fp};
}
const db=(f,{mutate=false,lateHold=false}={})=>{let h=0;return {query:async(sql,args)=>{
 if(sql.includes('cj_historical_anomalies'))return {rows:lateHold&&++h===2?[{open_ms:f.m.startMs,id:'a'.repeat(64),status:'HOLD_MANUAL_REVIEW'}]:[]};
 assert.ok(sql.includes(f.m.exchange==='BITUNIX'?'cj_historical_candles':'cj_binance_um_candles'));
 return {rows:f.a.filter(b=>b.time>=args[2]&&b.time<args[3]).slice(0,args[4]).map((r,i)=>{const b=mutate&&i===0?{...r,volume:r.volume+1}:r;return {open_ms:b.time,open_price:b.open,high_price:b.high,low_price:b.low,close_price:b.close,volume:b.volume,fingerprint:f.fp(b)};})};
 }};};
const opts={mode:'frozen',priceStep:.01,priceStepSource:'TEST_FIXTURE',memoryBytes:()=>100000000};
test('audited frozen adapter reuses exact evaluation and pivot counts; pages do not reset simulations',async()=>{
 const f=fixture(),x=await replayManifestSegment(db(f),f.m,{...opts,segmentIndex:0,pageSize:100}),y=await replayManifestSegment(db(f),f.m,{...opts,segmentIndex:0,pageSize:617});
 assert.equal(x.status,'AUDITED_SEGMENT_FROZEN_EVALUATION_VERIFIED');assert.equal(x.reportSha256,y.reportSha256);assert.notEqual(x.pages,y.pages);assert.equal(Object.keys(x.simulations).length,13);assert.equal(Object.values(x.simulations).flat().length,39);
 const original=createFrozenEvaluation({priceStep:.01,intervalMs:step,startIndex:PROTOCOL.warmupBars}),events=Object.fromEntries(CHANNELS.map(ch=>[ch,[]]));
 for(const b of f.parts[0]){const e=original.consume(b);for(const ch of CHANNELS)events[ch].push(...e[ch+'|original']);}const z=original.finish();
 assert.deepEqual(x.eventSha256,z.eventSha256);assert.deepEqual(x.simulations,z.simulations);assert.deepEqual(x.warningStats,z.warningStats);
 const p=classifySegmentPivots(f.parts[0],events,{warmup:PROTOCOL.warmupBars});
 assert.deepEqual(x.pivotDiagnostics.channels,Object.fromEntries(CHANNELS.map(ch=>[ch,p.channels[ch].counts])));assert.ok(x.noTrainingExport&&x.noTuning&&x.noPortfolioAggregation);
 const q=await replayManifestSegment(db(f),f.m,{...opts,segmentIndex:1,pageSize:100}),second=createFrozenEvaluation({priceStep:.01,intervalMs:step,startIndex:PROTOCOL.warmupBars});
 for(const b of f.parts[1])second.consume(b);assert.deepEqual(q.simulations,second.finish().simulations);
});
test('large segment keeps all frozen simulations and exact compact pivot counts without artificial split',async()=>{
 const f=fixture(MAX_PIVOT_BUFFER+1,'BINANCE_UM'),x=await replayManifestSegment(db(f),f.m,{...opts,segmentIndex:0,pageSize:1000});
 assert.equal(x.segment.bars,MAX_PIVOT_BUFFER+1);assert.equal(x.pivotDiagnostics.status,'ORIGINAL_PIVOT_COUNTS_VERIFIED');assert.equal(x.pivotDiagnostics.implementation,'CJ_SEGMENT_PIVOT_COMPACT_V1');assert.equal(Object.values(x.simulations).flat().length,39);assert.ok(KEYS.every(k=>x.eventSha256[k]));
});
test('evaluation gate, warmup, changed sequence and late hold fail closed',async()=>{
 const f=fixture(),bad=fixture(400),no={query(){throw Error('unexpected query')}};
 assert.equal((await runAuditedSegmentStream(no,{mode:'frozen',env:{CJ_HISTORICAL_SEGMENT_STREAM_ENABLED:'1'}})).status,'SEGMENT_FROZEN_DISABLED');
 assert.equal((await runAuditedSegmentStream(no,{mode:'frozen',env:{CJ_HISTORICAL_SEGMENT_STREAM_ENABLED:'1',CJ_HISTORICAL_SEGMENT_FROZEN_ENABLED:'1'}})).status,'SEGMENT_INPUT_DISABLED');
 assert.equal((await replayManifestSegment(no,bad.m,{...opts,segmentIndex:0})).status,'SEGMENT_FROZEN_INSUFFICIENT_WARMUP');
 await assert.rejects(()=>replayManifestSegment(db(f,{mutate:true}),f.m,{...opts,segmentIndex:0}),/AUDIT_MISMATCH/);
 await assert.rejects(()=>replayManifestSegment(db(f,{lateHold:true}),f.m,{...opts,segmentIndex:0}),/NEW_HOLD/);
});
