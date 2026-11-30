import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import pg from 'pg';
import {archiveVerifiedStreamManifest,archiveAuditedSegmentStream,streamArchiveIdentity,checkedStreamReport,verifyCachedStreamReport} from './historical-segmented-stream-archive.mjs';
import {replayManifestSegment} from './historical-segmented-stream.mjs';
import {VERSION as INPUT} from './historical-segmented-input.mjs';
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex'),start=Date.UTC(2022,0,1),step=3600000;
function fixture(){
 const a=Array.from({length:720},(_,i)=>{const open=100+8*Math.sin(i/11),close=open+Math.sin(i);return {time:start+i*step,open,close,high:Math.max(open,close)+.3,low:Math.min(open,close)-.3,volume:100+i%23};});
 const fp=b=>sha(['BTCUSDT','1h',b.time,b.open,b.high,b.low,b.close,b.volume]),h=createHash('sha256');
 for(const b of a)h.update(fp(b)+'\n');
 const s={startMs:start,endMs:start+a.length*step,bars:a.length,sequenceSha256:h.digest('hex')};
 const body={protocol:INPUT,status:'AUDITED_SEGMENT_MANIFEST_VERIFIED',exchange:'BITUNIX',symbol:'BTCUSDT',timeframe:'1h',intervalMs:step,startMs:s.startMs,endMs:s.endMs,targetBars:s.bars,verifiedBars:s.bars,excludedBars:0,segments:[s],gaps:[],auditPlanSha256:'b'.repeat(64),noSyntheticBars:true,noCrossGapReplay:true,noTrading:true,noPromotion:true};
 return {m:{...body,manifestSha256:sha(body)},a,fp};
}
const opts={segmentIndex:0,priceStep:.01,priceStepSource:'TEST_FIXTURE',mode:'frozen',pageSize:100,env:{CJ_ARCHIVE_DISK_BUDGET_BYTES:'1000000000'}};
const rows=(f,args)=>f.a.filter(b=>b.time>=args[2]&&b.time<args[3]).slice(0,args[4]).map(b=>({open_ms:b.time,open_price:b.open,high_price:b.high,low_price:b.low,close_price:b.close,volume:b.volume,fingerprint:f.fp(b)}));
const stored=x=>({identity:x.identity,report_sha:x.reportSha256,archive_sha:x.archiveSha256,raw_bytes:x.rawBytes,report_gzip:x.gzip});
test('stream archive identity and exact readback ignore page size but distinguish mode and precision',async()=>{
 const f=fixture(),db={query:async(sql,args)=>({rows:sql.includes('cj_historical_anomalies')?[]:rows(f,args)})};
 const r=await replayManifestSegment(db,f.m,{...opts,memoryBytes:()=>100000000}),x=checkedStreamReport(r,f.m,opts);
 assert.equal(x.id,streamArchiveIdentity(f.m,{...opts,pageSize:500}).id);
 assert.notEqual(x.id,streamArchiveIdentity(f.m,{...opts,mode:'original'}).id);
 assert.notEqual(x.id,streamArchiveIdentity(f.m,{...opts,priceStep:.02}).id);
 const {pages,...body}=r;assert.deepEqual(verifyCachedStreamReport(stored(x),f.m,opts),body);
 assert.throws(()=>verifyCachedStreamReport({...stored(x),report_gzip:Buffer.from('bad')},f.m,opts));
 assert.throws(()=>verifyCachedStreamReport(stored(x),f.m,{...opts,priceStep:.02}),/CACHE_SCOPE/);
 assert.throws(()=>checkedStreamReport({...r,noTrainingExport:false},f.m,opts),/REPORT_SCOPE/);
});
test('disabled flags and incomplete audit fail before opening archival transaction',async()=>{
 const no={query(){throw Error('unexpected query')},connect(){throw Error('unexpected connect')}};
 assert.equal((await archiveAuditedSegmentStream(no,{...opts,env:{}})).status,'STREAM_ARCHIVE_DISABLED');
 const f=fixture(),pool={query:async(sql)=>{assert.ok(sql.includes('cj_historical_integrity_audit'));return {rows:[]};},connect:no.connect};
 const r=await archiveAuditedSegmentStream(pool,{...opts,exchange:f.m.exchange,symbol:f.m.symbol,timeframe:f.m.timeframe,env:{CJ_HISTORICAL_SEGMENT_STREAM_ARCHIVE_ENABLED:'1',CJ_HISTORICAL_SEGMENT_STREAM_ENABLED:'1',CJ_HISTORICAL_SEGMENTED_INPUT_ENABLED:'1',CJ_HISTORICAL_SEGMENT_FROZEN_ENABLED:'1'}});
 assert.equal(r.status,'SEGMENT_AWAITING_COMPLETE_AUDIT');
});
test('isolated PostgreSQL: concurrent identity lock, immutable archive, new pool resume without replay, corrupt cache refused',{skip:!process.env.CJ_TEST_POSTGRES_URL},async()=>{
 const f=fixture(),url=process.env.CJ_TEST_POSTGRES_URL,pool=new pg.Pool({connectionString:url,max:4});let next;
 try{
  await pool.query('CREATE TABLE cj_historical_candles(symbol text,timeframe text,open_ms bigint,open_price double precision,high_price double precision,low_price double precision,close_price double precision,volume double precision,candle_sha256 char(64),PRIMARY KEY(symbol,timeframe,open_ms))');
  await pool.query('CREATE TABLE cj_historical_anomalies(id char(64),exchange text,symbol text,timeframe text,open_ms bigint,status text)');
  for(const b of f.a)await pool.query('INSERT INTO cj_historical_candles VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',['BTCUSDT','1h',b.time,b.open,b.high,b.low,b.close,b.volume,f.fp(b)]);
  const x=streamArchiveIdentity(f.m,opts),lock=await pool.connect();
  try{await lock.query('BEGIN');await lock.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[x.id]);assert.equal((await archiveVerifiedStreamManifest(pool,f.m,opts)).status,'STREAM_ARCHIVE_BUSY');await lock.query('ROLLBACK');}finally{lock.release();}
  const first=await archiveVerifiedStreamManifest(pool,f.m,opts);assert.equal(first.status,'STREAM_REPORT_ARCHIVED_VERIFIED');
  await pool.end();
  next=new pg.Pool({connectionString:url,max:2});let reads=0;
  const tracked={connect:async()=>{const c=await next.connect();return {query:(sql,args)=>{if(sql.includes('FROM cj_historical_candles'))reads++;return c.query(sql,args);},release:()=>c.release()};}};
  const second=await archiveVerifiedStreamManifest(tracked,f.m,{...opts,pageSize:500});assert.equal(second.status,'STREAM_REPORT_ALREADY_ARCHIVED_VERIFIED');assert.equal(second.reportSha256,first.reportSha256);assert.equal(reads,0);
  assert.equal(Number((await next.query('SELECT count(*) AS n FROM cj_segmented_historical_reports')).rows[0].n),1);
  await next.query('UPDATE cj_segmented_historical_reports SET archive_sha256=$1 WHERE id=$2',['c'.repeat(64),x.id]);
  await assert.rejects(()=>archiveVerifiedStreamManifest(tracked,f.m,opts),/CACHE_SHA/);assert.equal(reads,0);
 }finally{if(!pool.ended)await pool.end();if(next)await next.end();}
});
