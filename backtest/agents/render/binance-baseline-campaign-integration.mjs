import assert from 'node:assert/strict';
import pg from 'pg';import {createHash} from 'node:crypto';import {gzipSync,gunzipSync} from 'node:zlib';
import {campaignCases,pilotCases,runBinanceBaselinePilot,readCanonicalArchive,baselineAdmissionReady} from './binance-baseline-pilot.mjs';
import {runBinanceBaselineCampaign,observedPriceStep,remainingCases} from './binance-baseline-campaign.mjs';
import {initBinance,downloadArchive,PROTOCOL,EXPANSION_PROTOCOL,COHORT3_PROTOCOL} from './binance-library.mjs';
import {initializeAnomalyRegistry} from './historical-anomaly-registry.mjs';
import {createStreamingReplay,CHANNELS} from './streaming-originals.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const db=new pg.Pool({connectionString:process.env.CJ_TEST_POSTGRES_URL,max:3});
try{
 const done={status:'COHORT3_COMPLETE',verifiedArchives:2075,verifiedBars:1597750,results:[],counts:[{status:'VERIFIED',archives:2075,bars:1597750}]};
 assert.equal(baselineAdmissionReady(done),true);assert.equal(baselineAdmissionReady({...done,status:'BINANCE_BATCH_COMPLETE'}),true);assert.equal(baselineAdmissionReady({...done,verifiedArchives:2074}),false);assert.equal(baselineAdmissionReady({...done,counts:[...done.counts,{status:'RETRY',archives:1,bars:2880}]}),false);assert.equal(baselineAdmissionReady({...done,results:[{}]}),false);console.log('CJ_BASELINE_PRODUCTION_STATUS_PASS');
 const cases=campaignCases(),pilots=pilotCases();assert.equal(cases.length,75);assert.equal(cases.reduce((n,c)=>n+c.bars,0),4476306);assert.equal(pilots[0].bars,1826);assert.equal(pilots[1].bars,175296);
 assert.equal((await runBinanceBaselinePilot(null)).status,'BASELINE_PILOT_DISABLED');
 for(const p of [PROTOCOL,EXPANSION_PROTOCOL,COHORT3_PROTOCOL])await initBinance(db,p);
 await initializeAnomalyRegistry(db);
 await db.query("ALTER TABLE cj_binance_um_receipts ADD COLUMN receipt_kind text NOT NULL DEFAULT 'NATIVE_ZIP'");
 assert.equal((await runBinanceBaselinePilot(db,{approvedPilot:true})).status,'BASELINE_AWAITING_COMPLETE_BINANCE');
 // Test-only prior report metadata fixture; no claim about production price step.
 await db.query("CREATE TABLE cj_l6_cross_exchange_reports(symbol text,timeframe text,engine_version text,report_sha256 char(64),report_gzip bytea,raw_bytes bigint,binance_sha char(64))");
 const binanceSha='a'.repeat(64),p={protocol:'CJ_L6_MATCHED_EXCHANGE_DAILY_V1',symbol:'BTCUSDT',timeframe:'1d',priceStep:.1,priceStepPolicy:'SAME_ARCHIVED_BITUNIX_RESEARCH_STEP_ON_BOTH_NOT_BINANCE_NATIVE_TICK',binance:{sourceSequenceSha256:binanceSha,priceStep:.1},noTuning:true};
 const raw=Buffer.from(JSON.stringify(p));await db.query("INSERT INTO cj_l6_cross_exchange_reports VALUES('BTCUSDT','1d',$1,$2,$3,$4,$5)",[p.protocol,sha(raw),gzipSync(raw),raw.length,binanceSha]);
 // Only the two BTC pilot pairs are real-data fixtures. Other queue statuses
 // below simulate the already-confirmed global admission, not actual archives.
 const expected=new Map();
 for(const c of pilots){
  const stream=createStreamingReplay({priceStep:.1,intervalMs:(c.endMs-c.startMs)/c.bars}),seq=createHash('sha256');
  for(let i=0;i<c.archives.length;i+=6){
   const jobs=c.archives.slice(i,i+6),data=await Promise.all(jobs.map(j=>downloadArchive(j)));
   for(let k=0;k<jobs.length;k++){
    const j=jobs[k],d=data[k];
    await db.query("INSERT INTO cj_binance_um_receipts(archive_key,zip_sha256,sequence_sha256,zip_bytes,bars) VALUES($1,$2,$3,$4,$5)",[j.key,d.digest,d.sequenceSha256,d.zip,j.bars]);
    await db.query("INSERT INTO cj_binance_um_candles(symbol,timeframe,open_ms,open_price,high_price,low_price,close_price,volume,candle_sha256,archive_key) SELECT $2,$3,v.open_ms,v.open,v.high,v.low,v.close,v.volume,v.candle_sha256,$4 FROM jsonb_to_recordset($1::jsonb) AS v(open_ms bigint,open double precision,high double precision,low double precision,close double precision,volume double precision,candle_sha256 text)",[JSON.stringify(d.rows),j.symbol,j.timeframe,j.key]);
    for(const b of d.rows){seq.update(b.candle_sha256+'\n');stream.consume({time:b.open_ms,open:b.open,high:b.high,low:b.low,close:b.close,volume:b.volume});}
   }
  }
  expected.set(c.timeframe,{...stream.finish(),sourceSha:seq.digest('hex')});console.log('CJ_BASELINE_REAL_FIXTURE_READY '+c.timeframe+' '+c.bars);
 }
 await db.query("UPDATE cj_binance_um_archive_queue SET status='VERIFIED'");
 const snapshot=async()=>({queue:(await db.query("SELECT archive_key,status,attempts FROM cj_binance_um_archive_queue ORDER BY archive_key")).rows,receipts:(await db.query("SELECT archive_key,trim(sequence_sha256) AS sha FROM cj_binance_um_receipts ORDER BY archive_key")).rows});
 const before=await snapshot();global.gc?.();
 // Deliberate corruption late in the daily series: must rollback all staged pages.
 const j=pilots[0].archives[3],a=await readCanonicalArchive(db,j);const fp=a.rows[0].fingerprint;
 await db.query("UPDATE cj_binance_um_candles SET candle_sha256=$1 WHERE symbol=$2 AND timeframe=$3 AND open_ms=$4",['0'.repeat(64),j.symbol,j.timeframe,j.startMs]);
 await assert.rejects(runBinanceBaselinePilot(db,{approvedPilot:true}),/AUDIT_CANDLE_SHA/);
 const absent=await db.query("SELECT to_regclass('public.cj_binance_baseline_reports') AS report,to_regclass('public.cj_binance_baseline_signal_pages') AS pages");assert.equal(absent.rows[0].report,null);assert.equal(absent.rows[0].pages,null);
 await db.query("UPDATE cj_binance_um_candles SET candle_sha256=$1 WHERE symbol=$2 AND timeframe=$3 AND open_ms=$4",[fp,j.symbol,j.timeframe,j.startMs]);
 for(const c of pilots){
  global.gc?.();const z=await runBinanceBaselinePilot(db,{approvedPilot:true});assert.equal(z.status,'BINANCE_FROZEN_BASELINE_VERIFIED');assert.equal(z.timeframe,c.timeframe);assert.equal(z.bars,c.bars);assert.equal(z.indicatorCount,5);assert.equal(z.readerReplayVerified,true);assert.equal(z.sourceSequenceSha256,expected.get(c.timeframe).sourceSha);assert.deepEqual(z.counts,expected.get(c.timeframe).counts);assert.equal(z.pages,c.archiveCount);
  const report=await db.query("SELECT report_gzip,trim(report_sha) AS sha FROM cj_binance_baseline_reports WHERE timeframe=$1",[c.timeframe]);const bytes=gunzipSync(report.rows[0].report_gzip);assert.equal(sha(bytes),report.rows[0].sha);const r=JSON.parse(bytes);assert.deepEqual(r.eventSha256,expected.get(c.timeframe).eventSha256);assert.ok(CHANNELS.every(ch=>r.pivots.channels[ch].events===r.counts[ch]));assert.equal(r.noTrainingExport,true);
  console.log('CJ_BINANCE_BASELINE_PG_PASS '+JSON.stringify(z));
 }
 const complete=await runBinanceBaselinePilot(db,{approvedPilot:true});assert.equal(complete.status,'BINANCE_BASELINE_TWO_PILOTS_COMPLETE');assert.equal((await db.query("SELECT count(*)::int AS n FROM cj_binance_baseline_reports")).rows[0].n,2);
 assert.equal((await db.query("SELECT count(*)::int AS n FROM cj_binance_baseline_signal_pages")).rows[0].n,pilots.reduce((n,c)=>n+c.archiveCount,0));
 assert.deepEqual(await snapshot(),before);console.log('CJ_BINANCE_BASELINE_IDEMPOTENT_PASS 2 exact pilot pairs; existing archive queues and receipts preserved; corrupted fixture rollback; no training or trading');

 // New campaign must reuse the exact two existing pilot receipts, never rerun.
 assert.equal((await runBinanceBaselineCampaign(null)).status,'BASELINE_CAMPAIGN_DISABLED');
 assert.equal(observedPriceStep([{open_price:1e-7,high_price:2e-7,low_price:1e-7,close_price:1.23e-7}]),1e-9);
 assert.throws(()=>observedPriceStep([{open_price:0,high_price:1,low_price:1,close_price:1}]),/PRICE_SAMPLE/);
 const next=remainingCases(cases,new Set(pilots.map(c=>c.symbol+'|'+c.timeframe)));
 assert.equal(next.length,73);assert.equal(next[0].symbol,'1000PEPEUSDT');assert.equal(next[1].symbol,'ETHUSDT');
 const oldReportSnap=async()=>(await db.query("SELECT trim(id) AS id,trim(report_sha) AS sha,symbol,timeframe FROM cj_binance_baseline_reports WHERE protocol='CJ_BINANCE_FROZEN_BASELINE_PILOT_V1_20261206' ORDER BY id")).rows;
 const oldPageSnap=async()=>(await db.query("SELECT trim(p.id) AS id,page_no,trim(page_sha) AS sha,md5(body_gzip) AS bytes FROM cj_binance_baseline_signal_pages p JOIN cj_binance_baseline_reports r USING(id) WHERE r.protocol='CJ_BINANCE_FROZEN_BASELINE_PILOT_V1_20261206' ORDER BY p.id,page_no")).rows;
 const oldReports=await oldReportSnap(),oldPages=await oldPageSnap();
 async function ingestFixture(j){
  const d=await downloadArchive(j);
  await db.query("INSERT INTO cj_binance_um_receipts(archive_key,zip_sha256,sequence_sha256,zip_bytes,bars) VALUES($1,$2,$3,$4,$5)",[j.key,d.digest,d.sequenceSha256,d.zip,j.bars]);
  await db.query("INSERT INTO cj_binance_um_candles(symbol,timeframe,open_ms,open_price,high_price,low_price,close_price,volume,candle_sha256,archive_key) SELECT $2,$3,v.open_ms,v.open,v.high,v.low,v.close,v.volume,v.candle_sha256,$4 FROM jsonb_to_recordset($1::jsonb) AS v(open_ms bigint,open double precision,high double precision,low double precision,close double precision,volume double precision,candle_sha256 text)",[JSON.stringify(d.rows),j.symbol,j.timeframe,j.key]);
  return d;
 }
 for(const c of next.slice(0,2)){
  const first=cases.find(p=>p.symbol===c.symbol&&p.timeframe==='15m').archives[0],priceSource=await ingestFixture(first);
  const grid=observedPriceStep(priceSource.rows.slice(0,160).map(b=>({open_price:b.open,high_price:b.high,low_price:b.low,close_price:b.close})));
  const stream=createStreamingReplay({priceStep:grid,intervalMs:(c.endMs-c.startMs)/c.bars}),seq=createHash('sha256');
  for(let i=0;i<c.archives.length;i+=6){
   const data=await Promise.all(c.archives.slice(i,i+6).map(ingestFixture));
   for(const d of data)for(const b of d.rows){seq.update(b.candle_sha256+'\n');stream.consume({time:b.open_ms,open:b.open,high:b.high,low:b.low,close:b.close,volume:b.volume});}
  }
  expected.set(c.symbol,{...stream.finish(),sourceSha:seq.digest('hex'),grid});
 }
 const beforeFull=await snapshot();
 for(const [i,c] of next.slice(0,2).entries()){
  global.gc?.();const z=await runBinanceBaselineCampaign(db,{approvedCampaign:true});
  assert.equal(z.status,'BINANCE_FROZEN_BASELINE_VERIFIED');assert.equal(z.symbol,c.symbol);assert.equal(z.timeframe,'1d');assert.equal(z.completedPairs,i+3);assert.equal(z.completedConfigurations,(i+3)*5);assert.equal(z.targetConfigurations,375);assert.equal(z.priceStep,expected.get(c.symbol).grid);assert.deepEqual(z.counts,expected.get(c.symbol).counts);assert.equal(z.sourceSequenceSha256,expected.get(c.symbol).sourceSha);
  const report=await db.query("SELECT report_gzip FROM cj_binance_baseline_reports WHERE symbol=$1 AND timeframe='1d'",[c.symbol]);const rr=JSON.parse(gunzipSync(report.rows[0].report_gzip));assert.deepEqual(rr.eventSha256,expected.get(c.symbol).eventSha256);assert.equal(rr.noTrainingExport,true);
  console.log('CJ_BASELINE_CAMPAIGN_REAL_PASS '+JSON.stringify(z));
 }
 // Next pair has not been seeded: fail closed, preserve all four reports/pages.
 await assert.rejects(runBinanceBaselineCampaign(db,{approvedCampaign:true}),/BASELINE_RECEIPT_SCOPE/);
 assert.deepEqual(await oldReportSnap(),oldReports);assert.deepEqual(await oldPageSnap(),oldPages);assert.deepEqual(await snapshot(),beforeFull);
 assert.equal((await db.query("SELECT count(*)::int AS n FROM cj_binance_baseline_reports")).rows[0].n,4);
 console.log('CJ_BASELINE_CAMPAIGN_REUSE_PASS 2 old exact pilot reports and 166 pages preserved; 2 new real pairs; no duplicate or unverified admission');
}finally{await db.end();}

