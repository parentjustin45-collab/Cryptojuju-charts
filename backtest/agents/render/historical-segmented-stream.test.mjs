import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {replayManifestSegment,verifyStreamManifest,runAuditedSegmentStream} from './historical-segmented-stream.mjs';
import {createStreamingReplay} from './streaming-originals.mjs';
import {VERSION as INPUT} from './historical-segmented-input.mjs';
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex'),start=Date.UTC(2022,0,1),step=900000;
function fixture(exchange='BITUNIX',n=20501){
 const bars=Array.from({length:n+381},(_,i)=>{const c=100+8*Math.sin(i/11)+Math.sin(i/2),o=c+Math.sin(i);return {time:start+(i>=n?i+1:i)*step,open:o,close:c,high:Math.max(o,c)+.3,low:Math.min(o,c)-.3,volume:10+(i%17)*3};});
 const symbol='BTCUSDT',timeframe='15m',fp=b=>sha([...(exchange==='BINANCE_UM'?[exchange]:[]),symbol,timeframe,b.time,b.open,b.high,b.low,b.close,b.volume]);
 const parts=[bars.slice(0,n),bars.slice(n)];
 const segments=parts.map(a=>{const h=createHash('sha256');for(const b of a)h.update(fp(b)+'\n');return {startMs:a[0].time,endMs:a.at(-1).time+step,bars:a.length,sequenceSha256:h.digest('hex')};});
 const body={protocol:INPUT,status:'AUDITED_SEGMENT_MANIFEST_VERIFIED',exchange,symbol,timeframe,intervalMs:step,startMs:start,endMs:bars.at(-1).time+step,targetBars:bars.length+1,verifiedBars:bars.length,excludedBars:1,segments,gaps:[{time:start+n*step,anomalyId:'a'.repeat(64)}],auditPlanSha256:'b'.repeat(64),noSyntheticBars:true,noCrossGapReplay:true,noTrading:true,noPromotion:true};
 return {m:{...body,manifestSha256:sha(body)},parts,bars,fp};
}
function mock(f,{changed=false,gap=false,hold=false}={}){
 let queries=0,maxPage=0;
 return {get queries(){return queries},get maxPage(){return maxPage},query:async(sql,args)=>{
  if(sql.includes('cj_historical_anomalies'))return {rows:hold?[{open_ms:f.m.startMs,id:'a'.repeat(64),status:'HOLD_MANUAL_REVIEW'}]:[]};
  queries++;assert.ok(sql.includes(f.m.exchange==='BITUNIX'?'cj_historical_candles':'cj_binance_um_candles'));assert.ok(args[4]<=5000);maxPage=Math.max(maxPage,args[4]);
  const a=f.bars.filter(b=>b.time>=args[2]&&b.time<args[3]).slice(0,args[4]);
  if(gap&&queries===1)a.shift();
  return {rows:a.map((original,i)=>{const b=changed&&queries===1&&i===0?{...original,volume:original.volume+1}:original;return {open_ms:b.time,open_price:b.open,high_price:b.high,low_price:b.low,close_price:b.close,volume:b.volume,fingerprint:f.fp(b)};})};
 }};
}
const opts={priceStep:.01,priceStepSource:'TEST_FIXTURE',memoryBytes:()=>100000000};
test('new adapter exceeds former 20000 limit without resets; page sizes preserve exact hashes; reset at true gap',async()=>{
 const f=fixture(),db=mock(f),a=await replayManifestSegment(db,f.m,{...opts,segmentIndex:0,pageSize:1000}),b=await replayManifestSegment(mock(f),f.m,{...opts,segmentIndex:0,pageSize:2173}),c=await replayManifestSegment(mock(f),f.m,{...opts,segmentIndex:1,pageSize:100});
 assert.equal(a.status,'AUDITED_SEGMENT_STREAM_VERIFIED');assert.equal(a.segment.bars,20501);assert.equal(a.reportSha256,b.reportSha256);assert.notEqual(a.pages,b.pages);assert.equal(db.maxPage,1000);assert.ok(db.queries>20);
 const independent=createStreamingReplay({priceStep:.01,intervalMs:step});independent.consumePage(f.parts[1]);const z=independent.finish();assert.deepEqual(c.eventSha256,z.eventSha256);assert.deepEqual(c.counts,z.counts);assert.equal(c.scope,'ORIGINAL_SIGNAL_HASHES_ONLY');
});
test('new adapter binds Binance sequence, rejects mutated source even if row hash updated, gaps and newly held bars',async()=>{
 const f=fixture('BINANCE_UM',420);assert.equal((await replayManifestSegment(mock(f),f.m,{...opts,segmentIndex:0,pageSize:100})).status,'AUDITED_SEGMENT_STREAM_VERIFIED');
 await assert.rejects(()=>replayManifestSegment(mock(f,{changed:true}),f.m,{...opts,segmentIndex:0,pageSize:100}),/AUDIT_MISMATCH/);
 await assert.rejects(()=>replayManifestSegment(mock(f,{gap:true}),f.m,{...opts,segmentIndex:0,pageSize:100}),/SOURCE_GAP/);
 await assert.rejects(()=>replayManifestSegment(mock(f,{hold:true}),f.m,{...opts,segmentIndex:0,pageSize:100}),/NEW_HOLD/);
});
test('manifest hash, coverage and actual gap requirement; memory guard and disabled entry',async()=>{
 const f=fixture('BITUNIX',420),{manifestSha256,...body}=f.m;assert.throws(()=>verifyStreamManifest({...f.m,verifiedBars:1}),/MANIFEST/);
 const first=body.segments[0],split={...body,segments:[{...first,endMs:first.startMs+100*step,bars:100},{...first,startMs:first.startMs+100*step,bars:first.bars-100},body.segments[1]]};
 assert.throws(()=>verifyStreamManifest({...split,manifestSha256:sha(split)}),/ARTIFICIAL_SPLIT/);
 const db={query(){throw Error('unexpected query')}};
 assert.equal((await replayManifestSegment(db,f.m,{...opts,segmentIndex:0,memoryBytes:()=>250*1048576})).status,'SEGMENT_STREAM_PAUSED_MEMORY');
 assert.equal((await runAuditedSegmentStream(db,{env:{}})).status,'SEGMENT_STREAM_DISABLED');
 assert.equal((await runAuditedSegmentStream(db,{env:{CJ_HISTORICAL_SEGMENT_STREAM_ENABLED:'1'}})).status,'SEGMENT_INPUT_DISABLED');
});
