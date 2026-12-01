/* Tests extract REAL frontend functions from index.html. No parallel reimplementation. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const grab=(start,end)=>{
 const i=html.indexOf(start),j=html.indexOf(end,i+start.length);
 assert.ok(i>=0&&j>i,'frontend source missing: '+start);
 return html.slice(i,j);
};
const source=[
 grab('function normalizeHistoryBuckets(rows,f){','/* DEV V1.26.0 — validate Bitunix REST OHLC before using chart/indicators.'),
 grab('function cjPrepareBitunixHistoricalEnvelope(rows,tf,nowMs=Date.now()){','/* DEV-ONLY opt-in trace')
].join('\n');
const steps={'15m':900,'30m':1800,'1h':3600,'4h':14400,'1d':86400};
const {cjPrepareBitunixHistoricalEnvelope,cjValidateBitunixLiveEnvelope}=runInNewContext(
 source+'\n;({cjPrepareBitunixHistoricalEnvelope,cjValidateBitunixLiveEnvelope})',{
  Math,Number,Date,Map,JSON,
  bucketTime:(t,tf)=>Math.floor(Number(t)/steps[tf])*steps[tf],
  intervalSeconds:tf=>steps[tf]
 });
const t0=Date.UTC(2026,10,12)/1000;
const clean=(tf,n=500)=>{
 const step=steps[tf];
 return Array.from({length:n},(_,i)=>({time:t0+i*step,open:100,high:105,low:95,
  close:100,volume:1+i}));
};
for(const tf of ['15m','30m','1h','4h','1d']){
 test(tf+' actual chart loads 500 closed candles unchanged if OHLC coherent',()=>{
  const raw=clean(tf),out=cjPrepareBitunixHistoricalEnvelope(raw,tf,(raw.at(-1).time+2*steps[tf])*1000);
  assert.equal(out.status,'CLEAN_RAW');assert.equal(out.issues.length,0);
  assert.equal(out.data.length,500);assert.equal(out.checkedClosed,500);
  assert.deepEqual(JSON.parse(JSON.stringify(out.data)),raw);
 });
 test(tf+' derives only opening envelope, raw 500-candle history untouched',()=>{
  const raw=clean(tf),rawCopy=JSON.stringify(raw);
  raw[123]={...raw[123],high:99.9,close:97};
  raw[124]={...raw[124],open:97,high:103,low:96,close:100};
  const snapshot=JSON.stringify(raw);
  const out=cjPrepareBitunixHistoricalEnvelope(raw,tf,(raw.at(-1).time+2*steps[tf])*1000);
  assert.equal(out.status,'DERIVED_WITH_RAW_PROVENANCE');
  assert.equal(out.corrected.length,1);
  assert.equal(out.corrected[0].raw.high,99.9);
  assert.equal(out.data[123].high,100);
  assert.equal(out.raw[123].high,99.9);
  assert.equal(JSON.stringify(raw),snapshot);
  assert.notEqual(snapshot,rawCopy);
 });
 test(tf+' unknown bad OHLC blocks signals rather than invent prices',()=>{
  const raw=clean(tf);raw[123]={...raw[123],high:99.9,close:101};
  const out=cjPrepareBitunixHistoricalEnvelope(raw,tf,(raw.at(-1).time+2*steps[tf])*1000);
  assert.equal(out.status,'BLOCKED');assert.equal(out.corrected.length,0);
  assert.equal(out.issues.length,1);
  assert.equal(out.data[123].high,99.9);
 });
 test(tf+' missing candle in chart history is rejected',()=>{
  const raw=clean(tf);raw.splice(55,1);
  const out=cjPrepareBitunixHistoricalEnvelope(raw,tf,(raw.at(-1).time+2*steps[tf])*1000);
  assert.equal(out.status,'BLOCKED');
  assert.ok(out.issues.some(x=>x.reason==='MISSING_OR_REPEATED_BUCKET'));
 });
 test(tf+' live Kline OHLC envelope must be proven by previous close',()=>{
  const last={...clean(tf,2)[1],time:t0};
  const time=last.time+steps[tf],o={interval:tf,data:[last]};
  const candidate={time,open:100,high:99.9,low:95,close:97,volume:3};
  const good=cjValidateBitunixLiveEnvelope(o,candidate,time);
  assert.equal(good.ok,true);assert.equal(good.derived,true);
  assert.equal(good.bar.high,100);assert.equal(candidate.high,99.9);
  assert.equal(cjValidateBitunixLiveEnvelope(o,{...candidate,open:101},time).ok,false);
  assert.equal(cjValidateBitunixLiveEnvelope(o,{...candidate,close:101},time).ok,false);
 });
}
test('Chart passes exactly the validated series to indicators and data renderer',()=>{
 assert.match(html,/o\.cjHistoryRaw=prep\.raw;o\.cjHistoryQuality=prep/);
 assert.match(html,/if\(prep\.status==="BLOCKED"\)throw Error/);
 assert.match(html,/o\.data=prep\.data/);
 assert.match(html,/o\.cs\.setData\(o\.data\)/);
 assert.match(html,/renderIndicators\(o\);o\.ch\.timeScale\(\)\.fitContent\(\)/);
});

test('Bitunix oldest invalid bar is recovered from real preceding history before retaining 500 display bars',()=>{
 for(const tf of ['15m','30m','1h','4h','1d']){
  const raw=clean(tf),step=steps[tf],t=raw[0].time;
  raw[0]={...raw[0],open:100,high:99.9,low:96,close:97};
  raw[1]={...raw[1],open:97,high:103,low:96,close:100};
  const unavailable=cjPrepareBitunixHistoricalEnvelope(raw,tf,(raw.at(-1).time+2*step)*1000);
  assert.equal(unavailable.status,'BLOCKED');
  assert.equal(unavailable.issues[0].time,t);
  const preceding=Array.from({length:8},(_,i)=>({
   time:t-(8-i)*step,open:100,high:105,low:95,close:100,volume:10
  }));
  const resolved=cjPrepareBitunixHistoricalEnvelope([...preceding,...raw],tf,(raw.at(-1).time+2*step)*1000);
  assert.equal(resolved.status,'DERIVED_WITH_RAW_PROVENANCE');
  assert.equal(resolved.corrected.length,1);
  const trimmed=resolved.data.slice(-500);
  assert.equal(trimmed.length,500);
  assert.equal(trimmed[0].time,t);
  assert.equal(trimmed[0].high,100);
  assert.equal(resolved.raw.at(-500).high,99.9);
 }
});
test('Production-source loading recovers only the exact first candle on the same Bitunix source',()=>{
 assert.match(html,/async function cjFetchBitunixHistoryAnchors\(symbol,tf,oldestTime\)/);
 assert.match(html,/endTime:oldestTime\*1000-1,limit:8,type:"LAST_PRICE"/);
 assert.match(html,/rows\.some\(k=>k\.time===oldestTime-step\)/);
 assert.match(html,/prep\.issues\.length===1&&prep\.issues\[0\]\.reason==="UNVERIFIED_OPEN_ENVELOPE"/);
});

test('scanner and chart use same provenance and anchor preparation, no fallback or unvalidated signal series',async()=>{
 const now=Date.UTC(2026,10,30,21);
 let anchors=[],anchorCalls=0;
 // Extract existing implementation and substitute only the network boundary.
 const code=source.replace(/async function cjFetchBitunixHistoryAnchors\(symbol,tf,oldestTime\)\{[\s\S]*?\n\}/,'async function cjFetchBitunixHistoryAnchors(){return getAnchors()}');
 const {cjPrepareHistoryForUse:prepare,cjValidatedScannerHistory:scan}=runInNewContext(code+';({cjPrepareHistoryForUse,cjValidatedScannerHistory})',{
  Math,Number,Date:{now:()=>now},Map,JSON,
  bucketTime:(t,tf)=>Math.floor(Number(t)/steps[tf])*steps[tf],intervalSeconds:tf=>steps[tf],
  getAnchors:()=>{anchorCalls++;return anchors;}
 });
 for(const tf of ['30m','1d']){
  const step=steps[tf],current=Math.floor(now/1000/step)*step;
  const bars=Array.from({length:100},(_,i)=>({time:current-(99-i)*step,open:100,high:105,low:95,close:100,volume:1}));
  const h={source:'Bitunix Futures',rows:bars};
  let p=await prepare(h,'BTCUSDT',tf),s=await scan(h,'BTCUSDT',tf);
  assert.equal(p.status,'CLEAN_RAW');assert.equal(s.length,99);assert.equal(JSON.stringify(s),JSON.stringify(p.data.slice(0,-1)));
  const bad=bars.map(b=>({...b}));bad[12].high=99;bad[12].close=101;
  await assert.rejects(()=>scan({...h,rows:bad},'BTCUSDT',tf),/SCAN_HISTORY_NOT_VERIFIED/);
  await assert.rejects(()=>scan({...h,source:'Binance Futures'},'BTCUSDT',tf),/SCAN_HISTORY_NOT_VERIFIED/);
  await assert.rejects(()=>scan({...h,rows:bars.slice(-10)},'BTCUSDT',tf),/SCAN_HISTORY_INSUFFICIENT/);
  const corrected=bars.map(b=>({...b}));corrected[0].high=99;corrected[0].close=97;corrected[1].open=97;
  anchors=[{...bars[0],time:bars[0].time-step}];
  p=await prepare({...h,rows:corrected},'BTCUSDT',tf);
  s=await scan({...h,rows:corrected},'BTCUSDT',tf);
  assert.equal(p.status,'DERIVED_WITH_RAW_PROVENANCE');assert.equal(s[0].high,100);assert.equal(p.raw[0].high,99);assert.equal(JSON.stringify(s),JSON.stringify(p.data.slice(0,-1)));
 }
 assert.equal(anchorCalls,4);
 assert.match(html,/const data=await cjValidatedScannerHistory\(h,symbol,tf\)/);
 assert.match(html,/const data=await cjValidatedScannerHistory\(h,x.symbol,tf\)/);
 assert.match(html,/let prep=await cjPrepareHistoryForUse\(h,s,f\)/);
 assert.match(html,/cjSignalHistory126Verified/);
 assert.match(html,/rows.filter\(x=>x.source==="Bitunix"\)/);
});
