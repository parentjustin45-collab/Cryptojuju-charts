import test from 'node:test';import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';import {gzipSync} from 'node:zlib';import {readFile,writeFile} from 'node:fs/promises';import pg from 'pg';
import {auditPlan,VERSION as AUDIT} from './historical-integrity-audit.mjs';
import {marketPlan} from './historical-segmented-input.mjs';
import {historicalTargetFor} from './historical-period.mjs';
import {prepareSegmentMissionPlan,runSegmentMissionTick} from './historical-segmented-missions.mjs';
import {verifyCachedStreamReport} from './historical-segmented-stream-archive.mjs';
import {buildAuditedSegmentManifest} from './historical-segmented-input.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),symbol='BTCUSDT',timeframe='1d';
const flags={CJ_SEGMENT_STREAM_MISSIONS_ENABLED:'1',CJ_HISTORICAL_SEGMENT_STREAM_ARCHIVE_ENABLED:'1',CJ_HISTORICAL_SEGMENT_STREAM_ENABLED:'1',CJ_HISTORICAL_SEGMENTED_INPUT_ENABLED:'1',CJ_HISTORICAL_SEGMENT_FROZEN_ENABLED:'1'};
test('read-only proposal respects input disabled and incomplete audit before writing',async()=>{
 const no={query(){throw Error('unexpected query')}};
 assert.equal((await prepareSegmentMissionPlan(no,{env:{}})).status,'SEGMENT_INPUT_DISABLED');
 const db={query:async(sql)=>{assert.ok(sql.startsWith('SELECT'));return {rows:[]};}};
 assert.equal((await prepareSegmentMissionPlan(db,{env:flags})).status,'SEGMENT_AWAITING_COMPLETE_AUDIT');
});
test('isolated full pilot: real frozen plan shape, synthetic receipts and bars, approved mission through archive and verified completion',{skip:!process.env.CJ_TEST_POSTGRES_URL},async()=>{
 // Dedicated disposable CI checkout only. Temporarily substitute a synthetic
 // published precision proof to exercise the production proof reader unchanged.
 assert.equal(process.env.CJ_TEST_ISOLATED_CHECKOUT,'1');
 const url=new URL('../../HISTORICAL_LIBRARY_FINAL_AUDIT_2026-11-27.md',import.meta.url),original=await readFile(url),pool=new pg.Pool({connectionString:process.env.CJ_TEST_POSTGRES_URL,max:1});
 try{
  const plan=auditPlan(),ph=sha(JSON.stringify(plan)),market=marketPlan('BITUNIX',symbol,timeframe,plan);
  const a=Array.from({length:market.targetBars},(_,i)=>{const open=100+8*Math.sin(i/11)+i*.03,close=open+Math.sin(i);const time=market.startMs+i*market.step;return {time,open,close,high:Math.max(open,close)+.3,low:Math.min(open,close)-.3,volume:100+i%23};});
  const fp=b=>sha(JSON.stringify([symbol,timeframe,b.time,b.open,b.high,b.low,b.close,b.volume]));
  const seq=xs=>{const h=createHash('sha256');for(const b of xs)h.update(fp(b)+'\n');return h.digest('hex');};
  await pool.query('CREATE TABLE cj_historical_integrity_audit(id char(64) PRIMARY KEY,protocol text,plan_sha256 char(64),status text,report text,report_sha256 char(64))');
  await pool.query('CREATE TABLE cj_historical_candles(symbol text,timeframe text,open_ms bigint,open_price double precision,high_price double precision,low_price double precision,close_price double precision,volume double precision,candle_sha256 char(64),PRIMARY KEY(symbol,timeframe,open_ms))');
  await pool.query('CREATE TABLE cj_historical_anomalies(id char(64),exchange text,symbol text,timeframe text,open_ms bigint,status text)');
  await pool.query('CREATE TABLE cj_multiyear_replay_reports(symbol text,timeframe text,period_start_ms bigint,period_end_ms bigint,engine_version text,source_sequence_sha256 char(64),report_sha256 char(64),report_gzip bytea,raw_bytes bigint)');
  // Other markets' statuses are synthetic gate fixtures, not audited prices.
  await pool.query("INSERT INTO cj_historical_integrity_audit(id,protocol,plan_sha256,status) SELECT unnest($1::text[]),$2,$3,'VERIFIED'",[plan.map(u=>u.id),AUDIT,ph]);
  for(const u of market.units){
   const subset=a.filter(b=>b.time>=u.job.startMs&&b.time<u.job.endMs);
   const body=JSON.stringify({version:AUDIT,planHash:ph,id:u.id,kind:u.kind,key:u.key,status:'VERIFIED',targetBars:u.bars,verifiedBars:subset.length,excludedBars:0,sequenceSha256:seq(subset),sourceReceiptCoverage:true,partialReplay:false});
   await pool.query('UPDATE cj_historical_integrity_audit SET report=$2,report_sha256=$3 WHERE id=$1',[u.id,body,sha(body)]);
  }
  await pool.query('INSERT INTO cj_historical_candles SELECT $2,$3,x.t,x.o,x.h,x.l,x.c,x.v,x.fp FROM jsonb_to_recordset($1::jsonb) AS x(t bigint,o double precision,h double precision,l double precision,c double precision,v double precision,fp text)',[JSON.stringify(a.map(b=>({t:b.time,o:b.open,h:b.high,l:b.low,c:b.close,v:b.volume,fp:fp(b)}))),symbol,timeframe]);
  const target=historicalTargetFor(symbol,timeframe),source=seq(a.filter(b=>b.time>=target.startMs&&b.time<target.endMs));
  const raw=Buffer.from(JSON.stringify({sourceSequenceSha256:source,priceStep:.01})),baseSha=sha(raw);
  await pool.query('INSERT INTO cj_multiyear_replay_reports VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[symbol,timeframe,target.startMs,target.endMs,'CJ_FIVE_INDICATOR_TWO_YEAR_REPLAY_V1_20261124',source,baseSha,gzipSync(raw),raw.length]);
  await writeFile(url,'# SYNTHETIC CI FIXTURE ONLY\n\x60\x60\x60json\n'+JSON.stringify({status:'PASS',pairs:[{symbol,timeframe,sourceSequenceSha256:source,reportSha256:baseSha}]})+'\n\x60\x60\x60\n');
  const pre=await prepareSegmentMissionPlan(pool,{env:flags});assert.equal(pre.status,'MISSION_PLAN_PREPARED_NOT_APPROVED');assert.equal(pre.planSha256,sha(pre.plan));assert.equal(pre.precision.priceStep,.01);
  const tables=await pool.query("SELECT to_regclass('cj_segment_stream_missions') AS queue,to_regclass('cj_segmented_historical_reports') AS archive");assert.equal(tables.rows[0].queue,null);assert.equal(tables.rows[0].archive,null);
  const env={...flags,CJ_SEGMENT_STREAM_MISSION_PLAN:pre.plan,CJ_SEGMENT_STREAM_MISSION_APPROVED_SHA:pre.planSha256};
  const first=await runSegmentMissionTick(pool,new Date('2026-11-30T17:15:00Z'),{env});
  assert.equal(first.status,'COMPLETED');assert.equal(first.archiveId,pre.archiveId);assert.equal(first.paidCalls,0);
  const q=await pool.query('SELECT status,report,trim(report_sha) AS sha FROM cj_segment_stream_missions');assert.equal(q.rowCount,1);assert.equal(sha(q.rows[0].report),q.rows[0].sha);
  const receipt=JSON.parse(q.rows[0].report);assert.equal(receipt.archiveId,pre.archiveId);assert.ok(receipt.noTrainingExport);
  const m=await buildAuditedSegmentManifest(pool,{exchange:'BITUNIX',symbol,timeframe,env});
  const back=await pool.query('SELECT identity,trim(report_sha256) AS report_sha,trim(archive_sha256) AS archive_sha,raw_bytes,report_gzip FROM cj_segmented_historical_reports WHERE id=$1',[pre.archiveId]);
  const report=verifyCachedStreamReport(back.rows[0],m,{segmentIndex:0,mode:'frozen',...pre.precision});
  assert.equal(report.reportSha256,receipt.archiveReportSha256);assert.equal(Object.values(report.simulations).flat().length,39);assert.equal(report.pivotDiagnostics.status,'ORIGINAL_PIVOT_COUNTS_VERIFIED');
  assert.equal((await runSegmentMissionTick(pool,new Date('2026-11-30T18:15:00Z'),{env})).status,'MISSION_NO_DUE_WORK');
  assert.equal(Number((await pool.query('SELECT count(*) AS n FROM cj_segmented_historical_reports')).rows[0].n),1);
  // Changed precision evidence must fail closed, even with same published plan.
  await pool.query("UPDATE cj_multiyear_replay_reports SET report_sha256=$1",['c'.repeat(64)]);
  await assert.rejects(()=>prepareSegmentMissionPlan(pool,{env}),/MISSION_PRECISION_SHA/);
 }finally{await writeFile(url,original);await pool.end();}
});
