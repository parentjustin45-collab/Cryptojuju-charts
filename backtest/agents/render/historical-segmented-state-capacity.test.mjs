/* Disposable capacity test only: no live connection, no agent export.
 * Generate source pages on demand; do not retain 200k candle objects. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {VERSION as INPUT} from './historical-segmented-input.mjs';
import {MAX_BARS} from './historical-segmented-pivot-compact.mjs';
import {replayManifestSegment} from './historical-segmented-stream.mjs';
import {streamStateDetailPages} from './historical-segmented-state-stream.mjs';
import {CHANNELS} from './streaming-originals.mjs';
import {encodeVerifiedReport} from './historical-segmented-archive.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const start=Date.UTC(2020,0,1),step=900000,symbol='BTCUSDT',timeframe='15m';
const opts={segmentIndex:0,mode:'frozen',priceStep:.01,priceStepSource:'SYNTHETIC_CAPACITY_FIXTURE',pageSize:500};
function row(i){
 const open=100+8*Math.sin(i/11)+3*Math.sin(i/91),close=open+Math.sin(i*1.73);
 const b={time:start+i*step,open,close,high:Math.max(open,close)+.3,low:Math.min(open,close)-.3,volume:i%17===0?2000:100+i%23};
 const fp=sha(JSON.stringify([symbol,timeframe,b.time,b.open,b.high,b.low,b.close,b.volume]));
 return {open_ms:b.time,open_price:b.open,high_price:b.high,low_price:b.low,close_price:b.close,volume:b.volume,fingerprint:fp};
}
function manifest(n){
 const h=createHash('sha256');for(let i=0;i<n;i++)h.update(row(i).fingerprint+'\n');
 const segment={startMs:start,endMs:start+n*step,bars:n,sequenceSha256:h.digest('hex')};
 const body={protocol:INPUT,status:'AUDITED_SEGMENT_MANIFEST_VERIFIED',exchange:'BITUNIX',symbol,timeframe,intervalMs:step,startMs:start,endMs:segment.endMs,targetBars:n,verifiedBars:n,excludedBars:0,segments:[segment],gaps:[],auditPlanSha256:'b'.repeat(64),noSyntheticBars:true,noCrossGapReplay:true,noTrading:true,noPromotion:true};
 return {...body,manifestSha256:sha(JSON.stringify(body))};
}
function mock(n){
 return {query:async(sql,args)=>{
  if(sql.includes('cj_historical_anomalies'))return {rows:[]};
  assert.ok(sql.includes('FROM cj_historical_candles'));
  const offset=(args[2]-start)/step,limit=Math.min(args[4],n-offset);
  assert.ok(Number.isInteger(offset)&&offset>=0&&limit>=0&&limit<=500);
  return {rows:Array.from({length:limit},(_,i)=>row(offset+i))};
 }};
}
test('200000 continuous bars: bounded full detailed streaming, exact counts and compressed page sink',async()=>{
 assert.equal(MAX_BARS,200000);
 const n=MAX_BARS,m=manifest(n),db=mock(n),t=performance.now();
 let peak=process.memoryUsage().rss;
 const sample=()=>{const rss=process.memoryUsage().rss;peak=Math.max(peak,rss);return rss;};
 const guard=()=>assert.ok(sample()<240*1048576,'RSS hard guard');
 const parent=await replayManifestSegment(db,m,{...opts,memoryBytes:sample});
 assert.equal(parent.status,'AUDITED_SEGMENT_FROZEN_EVALUATION_VERIFIED');
 assert.equal(parent.segment.bars,n);assert.equal(Object.values(parent.simulations).flat().length,39);
 const seen=Object.fromEntries(CHANNELS.map(ch=>[ch,0])),pageCounts={...seen};
 let rawBytes=0,gzipBytes=0,maxPageBytes=0;
 const out=await streamStateDetailPages(db,m,parent,{pageSize:500,guard,onPage:p=>{
  assert.equal(p.page,pageCounts[p.channel]++);assert.ok(p.labels.length>0&&p.labels.length<=128);
  for(const l of p.labels)assert.ok(l.snapshots.length===3&&l.snapshots.every((v,j)=>v.offset===j-2&&v.time===l.time+(j-2)*step));
  const body={...p,parentReportSha256:parent.reportSha256,noTrainingExport:true};
  const encoded=encodeVerifiedReport({...body,reportSha256:sha(JSON.stringify(body))},JSON.stringify(['CAPACITY_TEST',p.channel,p.page]),{maxBytes:512*1024});
  rawBytes+=encoded.rawBytes;gzipBytes+=encoded.gzip.length;maxPageBytes=Math.max(maxPageBytes,encoded.rawBytes);seen[p.channel]+=p.labels.length;guard();
 }});
 assert.deepEqual(out.counts,seen);assert.deepEqual(out.pages,pageCounts);
 for(const ch of CHANNELS)assert.equal(seen[ch],parent.pivotDiagnostics.channels[ch].eligible+parent.pivotDiagnostics.channels[ch].missed);
 assert.ok(gzipBytes>0&&gzipBytes<rawBytes);
 console.log('CJ_DETAIL_CAPACITY '+JSON.stringify({bars:n,labels:Object.values(seen).reduce((a,b)=>a+b,0),pages:Object.values(pageCounts).reduce((a,b)=>a+b,0),rawBytes,gzipBytes,maxPageBytes,peakSampledRssBytes:peak,elapsedMs:Math.round(performance.now()-t),source:'SYNTHETIC_GENERATED',persistent:false}));
 await assert.rejects(()=>streamStateDetailPages({query(){throw Error('UNEXPECTED_QUERY');}},manifest(n+1),{...parent,segment:{...parent.segment,bars:n+1}},{onPage(){throw Error('UNEXPECTED_PAGE');}}),/STREAM_DETAIL_SCOPE/);
});
test('isolated PostgreSQL: interrupted long detail transaction rolls back; corrupt index/page read refused without source replay',{skip:!process.env.CJ_TEST_POSTGRES_URL},async()=>{
 assert.equal(process.env.CJ_TEST_ISOLATED_CHECKOUT,'1');
 const {default:pg}=await import('pg');
 const {archiveVerifiedStreamManifest}=await import('./historical-segmented-stream-archive.mjs');
 const {archiveVerifiedLongStateDetails}=await import('./historical-segmented-state-stream-archive.mjs');
 const pool=new pg.Pool({connectionString:process.env.CJ_TEST_POSTGRES_URL,max:1}),n=6001,m=manifest(n);
 const o={...opts,env:{CJ_ARCHIVE_DISK_BUDGET_BYTES:'1000000000'}};
 try{
  await pool.query('CREATE TABLE cj_historical_candles(symbol text,timeframe text,open_ms bigint,open_price double precision,high_price double precision,low_price double precision,close_price double precision,volume double precision,candle_sha256 char(64),PRIMARY KEY(symbol,timeframe,open_ms))');
  await pool.query('CREATE TABLE cj_historical_anomalies(id char(64),exchange text,symbol text,timeframe text,open_ms bigint,status text)');
  for(let i=0;i<n;i+=500){
   const a=Array.from({length:Math.min(500,n-i)},(_,j)=>row(i+j));
   await pool.query('INSERT INTO cj_historical_candles SELECT $2,$3,x.open_ms,x.open_price,x.high_price,x.low_price,x.close_price,x.volume,x.fingerprint FROM jsonb_to_recordset($1::jsonb) AS x(open_ms bigint,open_price double precision,high_price double precision,low_price double precision,close_price double precision,volume double precision,fingerprint text)',[JSON.stringify(a),symbol,timeframe]);
  }
  const parent=await archiveVerifiedStreamManifest(pool,m,o);assert.equal(parent.status,'STREAM_REPORT_ARCHIVED_VERIFIED');
  const count=async()=>Number((await pool.query('SELECT count(*) AS n FROM cj_segmented_historical_reports')).rows[0].n);
  let writes=0;
  const wrap=fn=>({connect:async()=>{const c=await pool.connect();return {query:(sql,args)=>fn(c,sql,args),release:()=>c.release()};}});
  const broken=wrap((c,sql,args)=>{if(sql.includes('INSERT INTO cj_segmented_historical_reports')&&++writes===2)throw Error('TEST_INTERRUPTED_DETAIL');return c.query(sql,args);});
  await assert.rejects(()=>archiveVerifiedLongStateDetails(broken,m,o),/TEST_INTERRUPTED_DETAIL/);
  assert.equal(writes,2);assert.equal(await count(),1);
  const done=await archiveVerifiedLongStateDetails(pool,m,o);assert.equal(done.status,'STREAM_DETAIL_ARCHIVED_VERIFIED');
  const before=await count();assert.ok(before>2);
  for(const kind of ['INDEX','PAGE']){
   let injected=0,sourceReads=0;
   const corrupted=wrap(async(c,sql,args)=>{
    if(sql.includes('FROM cj_historical_candles'))sourceReads++;
    const q=await c.query(sql,args);
    if(sql.includes('FROM cj_segmented_historical_reports')&&q.rowCount===1&&q.rows[0].identity?.includes('CJ_STREAM_STATE_DETAIL_V2')&&JSON.parse(q.rows[0].identity)[2]===kind){injected++;return {...q,rows:[{...q.rows[0],archive_sha:'0'.repeat(64)}]};}
    return q;
   });
   await assert.rejects(()=>archiveVerifiedLongStateDetails(corrupted,m,o),/STREAM_DETAIL_CACHE_SHA/);
   assert.equal(injected,1);assert.equal(sourceReads,0);assert.equal(await count(),before);
  }
  const again=await archiveVerifiedLongStateDetails(pool,m,o);assert.equal(again.status,'STREAM_DETAIL_ALREADY_VERIFIED');assert.equal(again.reportSha256,done.reportSha256);assert.equal(await count(),before);
 }finally{await pool.end();}
});


// Same fixture as the prior sink benchmark; exercise the actual immutable
// archive path at the ceiling, in a fresh disposable PostgreSQL database.
test('200000 PostgreSQL persistence ceiling, full readback and reconnect without replay',{skip:!process.env.CJ_TEST_POSTGRES_URL},async()=>{
 assert.equal(process.env.CJ_TEST_ISOLATED_CHECKOUT,'1');
 const {default:pg}=await import('pg');
 const {archiveVerifiedStreamManifest}=await import('./historical-segmented-stream-archive.mjs');
 const {archiveVerifiedLongStateDetails}=await import('./historical-segmented-state-stream-archive.mjs');
 const url=process.env.CJ_TEST_POSTGRES_URL;
 let pool=new pg.Pool({connectionString:url,max:1}),n=MAX_BARS,m=manifest(n);
 const o={...opts,env:{CJ_ARCHIVE_DISK_BUDGET_BYTES:'1000000000'}};
 const started=performance.now();
 let peak=process.memoryUsage().rss,reads=0,writes=0;
 const sample=()=>{peak=Math.max(peak,process.memoryUsage().rss);};
 const tracked=()=>({connect:async()=>{
  const c=await pool.connect();
  return {query:async(sql,args)=>{sample();if(sql.includes('FROM cj_historical_candles'))reads++;if(sql.includes('INSERT INTO cj_segmented_historical_reports'))writes++;const q=await c.query(sql,args);sample();return q;},release:()=>c.release()};
 }});
 const size=async()=>Number((await pool.query('SELECT pg_database_size(current_database())::bigint AS bytes')).rows[0].bytes);
 const stats=async()=>{const q=(await pool.query("SELECT count(*)::int AS rows,coalesce(sum(raw_bytes),0)::bigint AS raw_bytes,coalesce(sum(octet_length(report_gzip)),0)::bigint AS gzip_bytes,pg_total_relation_size('cj_segmented_historical_reports')::bigint AS relation_bytes FROM cj_segmented_historical_reports")).rows[0];return Object.fromEntries(Object.entries(q).map(([k,v])=>[k,Number(v)]));};
 try{
  await pool.query('CREATE TABLE cj_historical_candles(symbol text,timeframe text,open_ms bigint,open_price double precision,high_price double precision,low_price double precision,close_price double precision,volume double precision,candle_sha256 char(64),PRIMARY KEY(symbol,timeframe,open_ms))');
  await pool.query('CREATE TABLE cj_historical_anomalies(id char(64),exchange text,symbol text,timeframe text,open_ms bigint,status text)');
  for(let i=0;i<n;i+=500){
   const a=Array.from({length:Math.min(500,n-i)},(_,j)=>row(i+j));
   await pool.query('INSERT INTO cj_historical_candles SELECT $2,$3,x.open_ms,x.open_price,x.high_price,x.low_price,x.close_price,x.volume,x.fingerprint FROM jsonb_to_recordset($1::jsonb) AS x(open_ms bigint,open_price double precision,high_price double precision,low_price double precision,close_price double precision,volume double precision,fingerprint text)',[JSON.stringify(a),symbol,timeframe]);sample();
  }
  assert.equal(Number((await pool.query('SELECT count(*) AS n FROM cj_historical_candles')).rows[0].n),n);
  const before=await size(),t=performance.now();
  const parent=await archiveVerifiedStreamManifest(tracked(),m,o);assert.equal(parent.status,'STREAM_REPORT_ARCHIVED_VERIFIED');
  const parentMs=Math.round(performance.now()-t),t2=performance.now();
  const detail=await archiveVerifiedLongStateDetails(tracked(),m,o);assert.equal(detail.status,'STREAM_DETAIL_ARCHIVED_VERIFIED');
  const detailMs=Math.round(performance.now()-t2);
  const labels=Object.values(detail.channels).reduce((s,c)=>s+c.labels,0),pages=Object.values(detail.channels).reduce((s,c)=>s+c.pages,0);
  assert.equal(labels,105814);assert.equal(pages,830);
  const saved=await stats(),after=await size();assert.equal(saved.rows,pages+2);assert.equal(writes,pages+2);assert.ok(saved.gzip_bytes>0&&saved.gzip_bytes<saved.raw_bytes);
  const firstReads=reads;assert.ok(firstReads>0);await pool.end();pool=new pg.Pool({connectionString:url,max:1});reads=0;writes=0;
  const t3=performance.now(),parentAgain=await archiveVerifiedStreamManifest(tracked(),m,{...o,pageSize:137}),again=await archiveVerifiedLongStateDetails(tracked(),m,{...o,pageSize:137});
  const reopenMs=Math.round(performance.now()-t3);
  assert.equal(parentAgain.status,'STREAM_REPORT_ALREADY_ARCHIVED_VERIFIED');assert.equal(parentAgain.reportSha256,parent.reportSha256);
  assert.equal(again.status,'STREAM_DETAIL_ALREADY_VERIFIED');assert.equal(again.id,detail.id);assert.equal(again.reportSha256,detail.reportSha256);assert.deepEqual(again.channels,detail.channels);
  assert.equal(reads,0);assert.equal(writes,0);assert.deepEqual(await stats(),saved);
  assert.ok(peak<240*1048576,'sampled RSS ceiling');
  console.log('CJ_DETAIL_PG_CAPACITY '+JSON.stringify({bars:n,labels,pages,...saved,dbBeforeBytes:before,dbAfterBytes:after,dbGrowthBytes:after-before,parentMs,detailMs,reopenMs,totalMs:Math.round(performance.now()-started),peakSampledRssBytes:peak,initialCandleQueries:firstReads,reopenCandleQueries:reads,reopenArchiveWrites:writes,parentSha:parent.reportSha256,detailSha:detail.reportSha256,source:'SYNTHETIC_GENERATED',persistent:true,isolated:true}));
 }finally{await pool.end();}
});
