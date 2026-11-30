import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import pg from 'pg';
import {VERSION as INPUT} from './historical-segmented-input.mjs';
import {replayManifestSegment} from './historical-segmented-stream.mjs';
import {archiveVerifiedStreamManifest,verifyCachedStreamReport} from './historical-segmented-stream-archive.mjs';
import {archiveVerifiedStateDetails,archiveAuditedStateDetails,buildStateDetailPages} from './historical-segmented-state-archive.mjs';
import {readSegmentArchive} from './historical-segmented-archive.mjs';
import {gunzipSync} from 'node:zlib';
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex'),start=Date.UTC(2022,0,1),step=3600000;
const opts={segmentIndex:0,priceStep:.01,priceStepSource:'TEST_FIXTURE',mode:'frozen',pageSize:500,env:{CJ_ARCHIVE_DISK_BUDGET_BYTES:'1000000000'}};
function fixture(n){
 const a=Array.from({length:n},(_,i)=>{const open=100+8*Math.sin(i/11),close=open+Math.sin(i);return {time:start+i*step,open,close,high:Math.max(open,close)+.3,low:Math.min(open,close)-.3,volume:i%17===0?2000:100+i%23};});
 const fp=b=>sha(['BTCUSDT','1h',b.time,b.open,b.high,b.low,b.close,b.volume]),h=createHash('sha256');
 for(const b of a)h.update(fp(b)+'\n');
 const s={startMs:start,endMs:start+n*step,bars:n,sequenceSha256:h.digest('hex')};
 const body={protocol:INPUT,status:'AUDITED_SEGMENT_MANIFEST_VERIFIED',exchange:'BITUNIX',symbol:'BTCUSDT',timeframe:'1h',intervalMs:step,startMs:s.startMs,endMs:s.endMs,targetBars:n,verifiedBars:n,excludedBars:0,segments:[s],gaps:[],auditPlanSha256:'b'.repeat(64),noSyntheticBars:true,noCrossGapReplay:true,noTrading:true,noPromotion:true};
 return {a,fp,m:{...body,manifestSha256:sha(body)}};
}
const mock=f=>({query:async(sql,args)=>({rows:sql.includes('cj_historical_anomalies')?[]:f.a.filter(b=>b.time>=args[2]&&b.time<args[3]).slice(0,args[4]).map(b=>({open_ms:b.time,open_price:b.open,high_price:b.high,low_price:b.low,close_price:b.close,volume:b.volume,fingerprint:f.fp(b)}))})});
test('feature detail pages reconcile exact original events and pivot counts, causal offsets only',async()=>{
 const f=fixture(1800),parent=await replayManifestSegment(mock(f),f.m,{...opts,memoryBytes:()=>100000000});
 const detail=buildStateDetailPages(f.a,parent),index=JSON.parse(gunzipSync(detail.index.gzip));
 assert.ok(detail.pages.length>0);assert.equal(index.pages.length,detail.pages.length);
 for(const p of detail.pages){const r=JSON.parse(gunzipSync(p.gzip));assert.equal(r.parentReportSha256,parent.reportSha256);assert.ok(r.noTrainingExport);assert.ok(r.labels.length<=128);for(const l of r.labels){assert.deepEqual(l.snapshots.map(s=>s.offset),[-2,-1,0]);assert.deepEqual(l.snapshots.map(s=>s.time),[l.time-2*step,l.time-step,l.time]);assert.ok(Object.keys(l.snapshots[2].values).length>0);}}
 assert.throws(()=>buildStateDetailPages(f.a,{...parent,eventSha256:{...parent.eventSha256,'vector|original':'a'.repeat(64)}}),/EVENT_PARITY/);
 const no={connect(){throw Error('unexpected connect')},query(){throw Error('unexpected query')}};
 assert.equal((await archiveAuditedStateDetails(no,{env:{}})).status,'STATE_DETAIL_DISABLED');
 assert.equal((await archiveVerifiedStateDetails(no,fixture(5001).m,opts)).status,'STATE_DETAIL_DEFERRED_LONG_SEGMENT');
});
test('isolated PG: short detail pages survive reconnect, long compact parent persists and resumes without candle reads',{skip:!process.env.CJ_TEST_POSTGRES_URL},async()=>{
 const url=process.env.CJ_TEST_POSTGRES_URL;let pool=new pg.Pool({connectionString:url,max:1});
 try{
  await pool.query('CREATE TABLE cj_historical_candles(symbol text,timeframe text,open_ms bigint,open_price double precision,high_price double precision,low_price double precision,close_price double precision,volume double precision,candle_sha256 char(64),PRIMARY KEY(symbol,timeframe,open_ms))');
  await pool.query('CREATE TABLE cj_historical_anomalies(id char(64),exchange text,symbol text,timeframe text,open_ms bigint,status text)');
  const f=fixture(5001),short=fixture(1800);
  await pool.query('INSERT INTO cj_historical_candles SELECT $2,$3,x.t,x.o,x.h,x.l,x.c,x.v,x.fp FROM jsonb_to_recordset($1::jsonb) AS x(t bigint,o double precision,h double precision,l double precision,c double precision,v double precision,fp text)',[JSON.stringify(f.a.map(b=>({t:b.time,o:b.open,h:b.high,l:b.low,c:b.close,v:b.volume,fp:f.fp(b)}))),'BTCUSDT','1h']);
  assert.equal((await archiveVerifiedStateDetails(pool,short.m,opts)).status,'STATE_DETAIL_PARENT_REQUIRED');
  const p=await archiveVerifiedStreamManifest(pool,short.m,opts);assert.equal(p.status,'STREAM_REPORT_ARCHIVED_VERIFIED');
  const d=await archiveVerifiedStateDetails(pool,short.m,opts);assert.equal(d.status,'STATE_DETAIL_ARCHIVED_VERIFIED');
  const long=await archiveVerifiedStreamManifest(pool,f.m,opts);assert.equal(long.status,'STREAM_REPORT_ARCHIVED_VERIFIED');
  const row=await readSegmentArchive(pool,long.id),back=verifyCachedStreamReport(row.rows[0],f.m,opts);assert.equal(back.pivotDiagnostics.implementation,'CJ_SEGMENT_PIVOT_COMPACT_V1');assert.equal(Object.values(back.simulations).flat().length,39);
  await pool.end();pool=new pg.Pool({connectionString:url,max:1});let reads=0;
  const tracked={connect:async()=>{const c=await pool.connect();return {query:(s,a)=>{if(s.includes('FROM cj_historical_candles'))reads++;return c.query(s,a)},release:()=>c.release()}}};
  const again=await archiveVerifiedStateDetails(tracked,short.m,opts);assert.equal(again.status,'STATE_DETAIL_ALREADY_VERIFIED');assert.equal(again.reportSha256,d.reportSha256);
  const longAgain=await archiveVerifiedStreamManifest(tracked,f.m,{...opts,pageSize:1000});assert.equal(longAgain.status,'STREAM_REPORT_ALREADY_ARCHIVED_VERIFIED');assert.equal(longAgain.reportSha256,long.reportSha256);assert.equal(reads,0);
  const idx=JSON.parse(gunzipSync((await readSegmentArchive(pool,d.id)).rows[0].report_gzip));assert.ok(idx.pages.length>0);
  await pool.query('UPDATE cj_segmented_historical_reports SET archive_sha256=$1 WHERE id=$2',['c'.repeat(64),idx.pages[0].id]);
  await assert.rejects(()=>archiveVerifiedStateDetails(tracked,short.m,opts),/CACHE_SHA/);assert.equal(reads,0);
 }finally{await pool.end();}
});
