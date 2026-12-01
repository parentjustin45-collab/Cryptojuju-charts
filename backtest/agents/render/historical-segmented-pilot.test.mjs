import test from 'node:test';import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';import {gzipSync,gunzipSync} from 'node:zlib';import {readFile,writeFile} from 'node:fs/promises';import pg from 'pg';
import {auditPlan,VERSION as AUDIT} from './historical-integrity-audit.mjs';
import {marketPlan} from './historical-segmented-input.mjs';
import {historicalTargetFor} from './historical-period.mjs';
import {prepareSegmentMissionPlan,runSegmentMissionTick,verifyCompletedDailyPilot,verifyCompletedLongPilot,NEXT_TIMEFRAMES,VERSION} from './historical-segmented-missions.mjs';
import {verifyCachedStreamReport,streamArchiveIdentity} from './historical-segmented-stream-archive.mjs';
import {buildAuditedSegmentManifest} from './historical-segmented-input.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),symbol='BTCUSDT',timeframe='1d';
const flags={CJ_SEGMENT_STREAM_MISSIONS_ENABLED:'1',CJ_HISTORICAL_SEGMENT_STREAM_ARCHIVE_ENABLED:'1',CJ_HISTORICAL_SEGMENT_STREAM_ENABLED:'1',CJ_HISTORICAL_SEGMENTED_INPUT_ENABLED:'1',CJ_HISTORICAL_SEGMENT_FROZEN_ENABLED:'1',CJ_HISTORICAL_SEGMENT_STATE_DETAIL_ENABLED:'1'};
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
  assert.deepEqual(pre.requiredArtifacts,['FROZEN_REPORT','STATE_DETAIL_INDEX']);
  // Deliberately interrupt only the detail stage in this disposable fixture.
  // The parent must have committed; the mission must not be COMPLETED.
  let stopped=0;
  const interrupted={query:(...a)=>pool.query(...a),connect:async()=>{
   const c=await pool.connect();
   return {query:(sql,args)=>{
    if(sql.includes('INSERT INTO cj_segmented_historical_reports')&&String(args?.[1]).includes('CJ_SEGMENT_STATE_DETAIL_V1')){stopped++;throw Error('TEST_DETAIL_INTERRUPTED');}
    return c.query(sql,args);
   },release:()=>c.release()};
  }};
  const partial=await runSegmentMissionTick(interrupted,new Date('2026-11-30T17:15:00Z'),{env});
  assert.equal(partial.status,'RETRY');assert.equal(stopped,1);
  assert.equal(Number((await pool.query('SELECT count(*) AS n FROM cj_segmented_historical_reports')).rows[0].n),1);
  const cached=await pool.query('SELECT trim(report_sha256) AS sha FROM cj_segmented_historical_reports WHERE id=$1',[pre.archiveId]);assert.equal(cached.rowCount,1);
  await pool.query("UPDATE cj_segment_stream_missions SET lease_until=now()-interval '1 minute' WHERE plan_sha=$1",[pre.planSha256]);
  let frozenReads=0,detailReads=0;
  const tracked={query:(...a)=>pool.query(...a),connect:async()=>{
   const c=await pool.connect();return {query:(sql,args)=>{
    if(sql.includes('FROM cj_historical_candles')){if(sql.includes('fingerprint'))frozenReads++;else detailReads++;}
    return c.query(sql,args);
   },release:()=>c.release()};
  }};
  const first=await runSegmentMissionTick(tracked,new Date('2026-11-30T18:15:00Z'),{env});
  assert.equal(frozenReads,0);assert.ok(detailReads>0);
  assert.equal(first.status,'COMPLETED');assert.equal(first.archiveId,pre.archiveId);assert.equal(first.paidCalls,0);assert.match(first.detailArchiveId,/^[a-f0-9]{64}$/);
  const q=await pool.query('SELECT status,report,trim(report_sha) AS sha FROM cj_segment_stream_missions');assert.equal(q.rowCount,1);assert.equal(sha(q.rows[0].report),q.rows[0].sha);
  const receipt=JSON.parse(q.rows[0].report);assert.equal(receipt.archiveId,pre.archiveId);assert.ok(receipt.noTrainingExport);assert.equal(receipt.detailArchiveId,first.detailArchiveId);assert.equal(receipt.archiveReportSha256,cached.rows[0].sha);
  const detail=await pool.query('SELECT report_gzip,trim(report_sha256) AS sha FROM cj_segmented_historical_reports WHERE id=$1',[first.detailArchiveId]);assert.equal(detail.rowCount,1);const index=JSON.parse(gunzipSync(detail.rows[0].report_gzip));assert.equal(index.reportSha256,receipt.detailReportSha256);assert.equal(index.parentReportSha256,receipt.archiveReportSha256);assert.ok(index.pages.length>0);assert.ok(index.noTrainingExport);
  const m=await buildAuditedSegmentManifest(pool,{exchange:'BITUNIX',symbol,timeframe,env});
  const back=await pool.query('SELECT identity,trim(report_sha256) AS report_sha,trim(archive_sha256) AS archive_sha,raw_bytes,report_gzip FROM cj_segmented_historical_reports WHERE id=$1',[pre.archiveId]);
  const report=verifyCachedStreamReport(back.rows[0],m,{segmentIndex:0,mode:'frozen',...pre.precision});
  assert.equal(report.reportSha256,receipt.archiveReportSha256);assert.equal(Object.values(report.simulations).flat().length,39);assert.equal(report.pivotDiagnostics.status,'ORIGINAL_PIVOT_COUNTS_VERIFIED');
  assert.equal((await runSegmentMissionTick(pool,new Date('2026-11-30T19:15:00Z'),{env})).status,'MISSION_NO_DUE_WORK');
  assert.equal(Number((await pool.query('SELECT count(*) AS n FROM cj_segmented_historical_reports')).rows[0].n),index.pages.length+2);

  // Extend the existing full-pilot fixture, not a new engine or queue.
  const priorProof={planSha:pre.planSha256,missionId:first.missionId,receiptSha:first.receiptSha256,archiveId:first.archiveId,detailId:first.detailArchiveId};
  const verifiedPrior=await verifyCompletedDailyPilot(pool,priorProof);assert.equal(verifiedPrior.status,'PRIOR_DAILY_VERIFIED');assert.equal(verifiedPrior.archiveRows,index.pages.length+2);
  await assert.rejects(()=>verifyCompletedDailyPilot(pool,{...priorProof,receiptSha:'0'.repeat(64)}),/PRIOR_DAILY_RECEIPT/);
  const tf='4h',longMarket=marketPlan('BITUNIX',symbol,tf,plan);
  assert.equal(longMarket.targetBars,5280);
  const bars=Array.from({length:longMarket.targetBars},(_,i)=>{const open=100+8*Math.sin(i/11)+i*.03,close=open+Math.sin(i);return {time:longMarket.startMs+i*longMarket.step,open,close,high:Math.max(open,close)+.3,low:Math.min(open,close)-.3,volume:100+i%23};});
  const fingerprint=b=>sha(JSON.stringify([symbol,tf,b.time,b.open,b.high,b.low,b.close,b.volume]));
  const sequence=xs=>{const h=createHash('sha256');for(const b of xs)h.update(fingerprint(b)+'\n');return h.digest('hex');};
  for(const u of longMarket.units){
   const subset=bars.filter(b=>b.time>=u.job.startMs&&b.time<u.job.endMs);
   const body=JSON.stringify({version:AUDIT,planHash:ph,id:u.id,kind:u.kind,key:u.key,status:'VERIFIED',targetBars:u.bars,verifiedBars:subset.length,excludedBars:0,sequenceSha256:sequence(subset),sourceReceiptCoverage:true,partialReplay:false});
   await pool.query('UPDATE cj_historical_integrity_audit SET report=$2,report_sha256=$3 WHERE id=$1',[u.id,body,sha(body)]);
  }
  for(let i=0;i<bars.length;i+=500)await pool.query('INSERT INTO cj_historical_candles SELECT $2,$3,x.t,x.o,x.h,x.l,x.c,x.v,x.fp FROM jsonb_to_recordset($1::jsonb) AS x(t bigint,o double precision,h double precision,l double precision,c double precision,v double precision,fp text)',[JSON.stringify(bars.slice(i,i+500).map(b=>({t:b.time,o:b.open,h:b.high,l:b.low,c:b.close,v:b.volume,fp:fingerprint(b)}))),symbol,tf]);
  const lt=historicalTargetFor(symbol,tf),ls=sequence(bars.filter(b=>b.time>=lt.startMs&&b.time<lt.endMs)),lr=Buffer.from(JSON.stringify({sourceSequenceSha256:ls,priceStep:.01})),lh=sha(lr);
  await pool.query('INSERT INTO cj_multiyear_replay_reports VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[symbol,tf,lt.startMs,lt.endMs,'CJ_FIVE_INDICATOR_TWO_YEAR_REPLAY_V1_20261124',ls,lh,gzipSync(lr),lr.length]);
  await writeFile(url,'# SYNTHETIC CI FIXTURE ONLY\n\x60\x60\x60json\n'+JSON.stringify({status:'PASS',pairs:[{symbol,timeframe,sourceSequenceSha256:source,reportSha256:baseSha},{symbol,timeframe:tf,sourceSequenceSha256:ls,reportSha256:lh}]})+'\n\x60\x60\x60\n');
  const lm=await buildAuditedSegmentManifest(pool,{exchange:'BITUNIX',symbol,timeframe:tf,env});
  const longId=streamArchiveIdentity(lm,{segmentIndex:0,mode:'frozen',priceStep:.01,priceStepSource:'ARCHIVED_BITUNIX_RESEARCH_STEP:'+lh}).id;
  const job={exchange:'BITUNIX',symbol,timeframe:tf,mode:'frozen',segmentIndex:0,manifestSha256:lm.manifestSha256,baselineReportSha256:lh,expectedArchiveId:longId,priorReceiptSha256:priorProof.receiptSha};
  const longPlan=JSON.stringify({protocol:VERSION,jobs:[job]}),le={...flags,CJ_HISTORICAL_SEGMENT_STATE_STREAM_ENABLED:'1',CJ_SEGMENT_STREAM_MISSION_PLAN:longPlan,CJ_SEGMENT_STREAM_MISSION_APPROVED_SHA:sha(longPlan)};
  const tick=(hour,extra={})=>runSegmentMissionTick(pool,new Date('2026-11-30T'+hour+':15:00Z'),{env:le,priorProof,...extra});
  await assert.rejects(()=>tick('20',{priorProof:{...priorProof,detailId:'0'.repeat(64)}}),/PRIOR_DAILY_SCOPE/);
  assert.equal(Number((await pool.query('SELECT count(*) AS n FROM cj_segment_stream_missions')).rows[0].n),1);
  const done=await tick('20');assert.equal(done.status,'COMPLETED');assert.equal(done.archiveId,longId);
  const longReceipt=await pool.query('SELECT report,trim(report_sha) AS sha FROM cj_segment_stream_missions WHERE plan_sha=$1',[sha(longPlan)]);assert.equal(longReceipt.rowCount,1);assert.equal(sha(longReceipt.rows[0].report),done.receiptSha256);
  const d=await pool.query('SELECT identity,report_gzip FROM cj_segmented_historical_reports WHERE id=$1',[done.detailArchiveId]);assert.equal(d.rowCount,1);assert.equal(JSON.parse(d.rows[0].identity)[0],'CJ_STREAM_STATE_DETAIL_V2');
  const idx=JSON.parse(gunzipSync(d.rows[0].report_gzip)),pages=Object.values(idx.channels).reduce((n,c)=>n+c.pages,0);
  assert.ok(pages>0);assert.equal(idx.reportSha256,JSON.parse(longReceipt.rows[0].report).detailReportSha256);
  assert.equal((await tick('21')).status,'MISSION_NO_DUE_WORK');
  assert.equal(Number((await pool.query('SELECT count(*) AS n FROM cj_segmented_historical_reports')).rows[0].n),verifiedPrior.archiveRows+pages+2);
  assert.deepEqual(await verifyCompletedDailyPilot(pool,priorProof),verifiedPrior);
  console.log('CJ_LONG_MISSION_FIXTURE '+JSON.stringify({bars:lm.segments[0].bars,pages,priorArchiveRows:verifiedPrior.archiveRows,duplicate:false,receipt:done.receiptSha256}));
  // Read the persisted long receipt and pages, without touching candles.
  const longProof={planSha:sha(longPlan),missionId:done.missionId,receiptSha:done.receiptSha256,archiveId:longId,detailId:done.detailArchiveId};
  const readOnly={query:async(sql,args)=>{assert.match(sql,/^SELECT/);assert.ok(!sql.includes('FROM cj_historical_candles'));return pool.query(sql,args);}};
  const checked=await verifyCompletedLongPilot(readOnly,longProof);assert.equal(checked.status,'PRIOR_LONG_VERIFIED');assert.equal(checked.bars,5280);assert.equal(checked.pages,pages);assert.equal(checked.archiveRows,pages+2);
  await assert.rejects(()=>verifyCompletedLongPilot(readOnly,{...longProof,receiptSha:'0'.repeat(64)}),/PRIOR_LONG_RECEIPT/);
  await assert.rejects(()=>verifyCompletedLongPilot(readOnly,{...longProof,detailId:'0'.repeat(64)}),/PRIOR_LONG_SCOPE/);
  // Handoff must take an idle 4h slot and leave the next plan unseeded.
  const nextJobs=NEXT_TIMEFRAMES.map((tf,i)=>({...job,timeframe:tf,expectedArchiveId:String(i+1).repeat(64),priorReceiptSha256:longProof.receiptSha}));
  const nextPlan=JSON.stringify({protocol:VERSION,jobs:nextJobs}),nextSha=sha(nextPlan);
  const handEnv={...le,CJ_SEGMENT_STREAM_NEXT_PLAN:nextPlan,CJ_SEGMENT_STREAM_NEXT_APPROVED_SHA:nextSha};
  const badEnv={...handEnv,CJ_SEGMENT_STREAM_NEXT_APPROVED_SHA:'0'.repeat(64)};
  const blocked=await tick('22',{env:badEnv,longProof});assert.equal(blocked.handoffStatus,'NEXT_SEQUENCE_BLOCKED');assert.equal(badEnv.CJ_SEGMENT_STREAM_MISSION_PLAN,longPlan);
  const handed=await tick('22',{env:handEnv,longProof});assert.equal(handed.status,'MISSION_NO_DUE_WORK');assert.equal(handed.handoffStatus,'NEXT_SEQUENCE_ACTIVATED');assert.equal(handed.nextPlanSha256,nextSha);assert.equal(handEnv.CJ_SEGMENT_STREAM_MISSION_PLAN,nextPlan);assert.equal(handEnv.CJ_SEGMENT_STREAM_NEXT_PLAN,undefined);
  assert.equal(Number((await pool.query('SELECT count(*) AS n FROM cj_segment_stream_missions WHERE plan_sha=$1',[nextSha])).rows[0].n),0);
  console.log('CJ_SEQUENCE_HANDOFF_FIXTURE '+JSON.stringify({status:handed.handoffStatus,priorBars:handed.prior.bars,next:handed.timeframes,seeded:0}));
  // Changed precision evidence must fail closed, even with same published plan.
  await pool.query("UPDATE cj_multiyear_replay_reports SET report_sha256=$1",['c'.repeat(64)]);
  await assert.rejects(()=>prepareSegmentMissionPlan(pool,{env}),/MISSION_PRECISION_SHA/);
 }finally{await writeFile(url,original);await pool.end();}
});
