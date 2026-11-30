import test from 'node:test';import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';import {gunzipSync} from 'node:zlib';
import {VERSION as INPUT} from './historical-segmented-input.mjs';
import {replayManifestSegment} from './historical-segmented-stream.mjs';
import {buildStateDetailPages} from './historical-segmented-state-archive.mjs';
import {streamStateDetailPages} from './historical-segmented-state-stream.mjs';
import {CHANNELS} from './streaming-originals.mjs';
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex'),start=Date.UTC(2022,0,1),step=900000;
function fixture(n){
 let seed=1234,close=100;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const a=Array.from({length:n},(_,i)=>{const open=close;close=Math.max(10,open*(1+(rnd()-.5)*.04));return {time:start+i*step,open,close,high:Math.max(open,close)+.05,low:Math.min(open,close)-.05,volume:i%17===0?2000:50+rnd()*250};});
 const fp=b=>sha(['BTCUSDT','15m',b.time,b.open,b.high,b.low,b.close,b.volume]),h=createHash('sha256');for(const b of a)h.update(fp(b)+'\n');
 const s={startMs:start,endMs:start+n*step,bars:n,sequenceSha256:h.digest('hex')},body={protocol:INPUT,status:'AUDITED_SEGMENT_MANIFEST_VERIFIED',exchange:'BITUNIX',symbol:'BTCUSDT',timeframe:'15m',intervalMs:step,startMs:s.startMs,endMs:s.endMs,targetBars:n,verifiedBars:n,excludedBars:0,segments:[s],gaps:[],auditPlanSha256:'b'.repeat(64),noSyntheticBars:true,noCrossGapReplay:true,noTrading:true,noPromotion:true};
 return {a,fp,m:{...body,manifestSha256:sha(body)}};
}
const db=f=>({query:async(sql,args)=>({rows:sql.includes('cj_historical_anomalies')?[]:f.a.slice((args[2]-start)/step,(args[2]-start)/step+args[4]).map(b=>({open_ms:b.time,open_price:b.open,high_price:b.high,low_price:b.low,close_price:b.close,volume:b.volume,fingerprint:f.fp(b)}))})});
const opts={segmentIndex:0,mode:'frozen',priceStep:.01,priceStepSource:'TEST_FIXTURE',memoryBytes:()=>100000000};
function near(a,b,path='root'){
 if(typeof a==='number'&&typeof b==='number'){assert.ok(Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(a),Math.abs(b)),path+' '+a+' != '+b);return;}
 if(a&&b&&typeof a==='object'&&typeof b==='object'){assert.deepEqual(Object.keys(a).sort(),Object.keys(b).sort(),path);for(const k of Object.keys(a))near(a[k],b[k],path+'.'+k);return;}assert.equal(a,b,path);
}
test('streamed labels and causal features equal short reference; page digests invariant',async()=>{
 const f=fixture(1800),parent=await replayManifestSegment(db(f),f.m,opts);
 const old=buildStateDetailPages(f.a,parent).pages.map(p=>JSON.parse(gunzipSync(p.gzip)));
 const a=[],b=[];const x=await streamStateDetailPages(db(f),f.m,parent,{pageSize:100,onPage:p=>a.push(p)}),y=await streamStateDetailPages(db(f),f.m,parent,{pageSize:431,onPage:p=>b.push(p)});
 assert.deepEqual(x,y);const sort=(p,q)=>p.channel.localeCompare(q.channel)||p.page-q.page;a.sort(sort);b.sort(sort);assert.deepEqual(a,b);
 const expected=old.map(({channel,page,labels})=>({channel,page,labels})).sort(sort);near(a,expected);
});
test('long streaming pages reconcile all counts and never exceed bounded page size',async()=>{
 const f=fixture(21001),parent=await replayManifestSegment(db(f),f.m,opts),seen=Object.fromEntries(CHANNELS.map(c=>[c,0]));
 const r=await streamStateDetailPages(db(f),f.m,parent,{pageSize:500,onPage:p=>{assert.ok(p.labels.length<=128);seen[p.channel]+=p.labels.length;}});
 assert.deepEqual(r.counts,seen);for(const ch of CHANNELS)assert.equal(seen[ch],parent.pivotDiagnostics.channels[ch].eligible+parent.pivotDiagnostics.channels[ch].missed);
 assert.ok(Object.values(seen).reduce((a,b)=>a+b,0)>0);
});

test('isolated PostgreSQL long detail persistence and idempotent reconnect',{skip:!process.env.CJ_TEST_POSTGRES_URL},async()=>{
 const {default:pg}=await import('pg');
 const {archiveVerifiedStreamManifest}=await import('./historical-segmented-stream-archive.mjs');
 const {archiveVerifiedLongStateDetails}=await import('./historical-segmented-state-stream-archive.mjs');
 const url=process.env.CJ_TEST_POSTGRES_URL;
 assert.equal(process.env.CJ_TEST_ISOLATED_CHECKOUT,'1');
 let pool=new pg.Pool({connectionString:url,max:1});
 const f=fixture(6001),o={...opts,pageSize:500,env:{CJ_ARCHIVE_DISK_BUDGET_BYTES:'1000000000'}};
 try{
  await pool.query('CREATE TABLE cj_historical_candles(symbol text,timeframe text,open_ms bigint,open_price double precision,high_price double precision,low_price double precision,close_price double precision,volume double precision,candle_sha256 char(64),PRIMARY KEY(symbol,timeframe,open_ms))');
  await pool.query('CREATE TABLE cj_historical_anomalies(id char(64),exchange text,symbol text,timeframe text,open_ms bigint,status text)');
  await pool.query('INSERT INTO cj_historical_candles SELECT $2,$3,x.t,x.o,x.h,x.l,x.c,x.v,x.fp FROM jsonb_to_recordset($1::jsonb) AS x(t bigint,o double precision,h double precision,l double precision,c double precision,v double precision,fp text)',[JSON.stringify(f.a.map(b=>({t:b.time,o:b.open,h:b.high,l:b.low,c:b.close,v:b.volume,fp:f.fp(b)}))),'BTCUSDT','15m']);
  assert.equal((await archiveVerifiedLongStateDetails(pool,f.m,o)).status,'STREAM_DETAIL_PARENT_REQUIRED');
  assert.equal((await archiveVerifiedStreamManifest(pool,f.m,o)).status,'STREAM_REPORT_ARCHIVED_VERIFIED');
  const first=await archiveVerifiedLongStateDetails(pool,f.m,o);
  assert.equal(first.status,'STREAM_DETAIL_ARCHIVED_VERIFIED');
  const expected=2+Object.values(first.channels).reduce((n,c)=>n+c.pages,0);
  await pool.end();pool=new pg.Pool({connectionString:url,max:1});let reads=0;
  const tracked={connect:async()=>{const c=await pool.connect();return {query:(s,a)=>{if(s.includes('FROM cj_historical_candles'))reads++;return c.query(s,a)},release:()=>c.release()}}};
  const again=await archiveVerifiedLongStateDetails(tracked,f.m,{...o,pageSize:137});
  assert.equal(again.status,'STREAM_DETAIL_ALREADY_VERIFIED');assert.equal(again.reportSha256,first.reportSha256);assert.deepEqual(again.channels,first.channels);assert.equal(reads,0);
  assert.equal(Number((await pool.query('SELECT count(*) AS n FROM cj_segmented_historical_reports')).rows[0].n),expected);
 }finally{await pool.end();}
});
