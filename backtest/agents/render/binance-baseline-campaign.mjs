/* Approved Dec 6 Binance-only full original baseline campaign.
 * Preserve exact two production pilot receipts, no rerun, no Bitunix reads.
 * One pair per existing idle Binance cycle; immutable reports, no tuning.
 */
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {gzipSync,gunzipSync} from 'node:zlib';
import {planArchives,PROTOCOL,EXPANSION_PROTOCOL,COHORT3_PROTOCOL} from './binance-library.mjs';
import {replayCanonicalBinanceReceipt} from './binance-composite-integration.mjs';
import {verifyAuditRows} from './historical-integrity-audit.mjs';
import {heldAnomalies} from './historical-anomaly-registry.mjs';
import {createStreamingReplay,CHANNELS,VERSION as ENGINE} from './streaming-originals.mjs';
import {createCompactPivotObserver} from './historical-segmented-pivot-compact.mjs';
import {storageState,storageBudget} from './storage-policy.mjs';
import {VERIFIED_INTERVALS} from '../research-batch.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),json=x=>JSON.stringify(x),need=(v,m)=>{if(!v)throw Error(m)};
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export const VERSION='CJ_BINANCE_FROZEN_BASELINE_CAMPAIGN_V1_20261206';
const PILOT_VERSION='CJ_BINANCE_FROZEN_BASELINE_PILOT_V1_20261206';
const PLAN_BYTES=await readFile(new URL('../../research/binance-15-baseline-campaign-plan-2026-12-06.json',import.meta.url));
const PLAN=JSON.parse(PLAN_BYTES),PLAN_SHA=sha(PLAN_BYTES);
const engineFiles=['streaming-originals.mjs','historical-segmented-pivot-compact.mjs','state-pivot-observer.mjs','historical-segmented-pivots.mjs','historical-integrity-audit.mjs','binance-composite-integration.mjs','binance-library.mjs','binance-baseline-pilot.mjs'];
const engineDigests=await Promise.all(engineFiles.map(async p=>[p,sha(await readFile(new URL(p,import.meta.url)))]));
const PILOT_ENGINE_SHA=sha(json(engineDigests));
const ENGINE_SHA=sha(json([...engineDigests,['binance-baseline-campaign.mjs',sha(await readFile(new URL('binance-baseline-campaign.mjs',import.meta.url)))]]));
export function campaignCases(){
 const jobs=[PROTOCOL,EXPANSION_PROTOCOL,COHORT3_PROTOCOL].flatMap((protocol,i)=>planArchives(protocol).map(j=>({...j,protocol,cohort:i+1})));
 need(PLAN.sourceExchange==='BINANCE_UM'&&PLAN.cases.length===75&&jobs.length===5925&&jobs.reduce((s,j)=>s+j.bars,0)===4476306,'BASELINE_PLAN_TOTAL');
 const cases=PLAN.cases.map(c=>{const archives=jobs.filter(j=>j.symbol===c.symbol&&j.timeframe===c.timeframe&&j.cohort===c.cohort).sort((a,b)=>a.startMs-b.startMs);
  need(archives.length===c.archiveCount&&archives[0]?.startMs===c.startMs&&archives.at(-1)?.endMs===c.endMs&&archives.every((j,i)=>!i||archives[i-1].endMs===j.startMs)&&archives.reduce((s,j)=>s+j.bars,0)===c.bars&&c.bars<=200000,'BASELINE_CASE_SCOPE');return {...c,archives};});
 need(new Set(cases.map(c=>c.symbol+'|'+c.timeframe)).size===75&&new Set(cases.map(c=>c.symbol)).size===15&&cases.reduce((s,c)=>s+c.archives.length,0)===5925,'BASELINE_CASE_UNIQUE');
 return cases;
}
export function baselineAdmissionReady(result){return ['COHORT3_COMPLETE','BINANCE_BATCH_COMPLETE'].includes(result?.status)&&result.verifiedArchives===2075&&result.verifiedBars===1597750&&Array.isArray(result.results)&&result.results.length===0&&Array.isArray(result.counts)&&result.counts.length===1&&result.counts[0].status==='VERIFIED'&&result.counts[0].archives===2075&&result.counts[0].bars===1597750;}
export function pilotCases(){const a=campaignCases();return ['1d','15m'].map(t=>a.find(c=>c.symbol==='BTCUSDT'&&c.timeframe===t));}
const guard=()=>need(process.memoryUsage().rss<240*1048576,'BASELINE_PAUSED_MEMORY');
const capacity=async(db,additional=0)=>{const q=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');need(!storageState(Number(q.rows[0]?.bytes),storageBudget(),additional).warning,'BASELINE_PAUSED_STORAGE');};
const checkScope=(r,j)=>r.status==='VERIFIED'&&r.protocol===j.protocol&&r.symbol===j.symbol&&r.timeframe===j.timeframe&&Number(r.start_ms)===j.startMs&&Number(r.end_ms)===j.endMs&&Number(r.target_bars)===j.bars&&Number(r.bars)===j.bars&&hex(r.digest)&&hex(r.seq);
export async function readCanonicalArchive(db,j,expected){
 const q=await db.query("SELECT q.status,q.protocol,q.symbol,q.timeframe,q.start_ms,q.end_ms,q.bars AS target_bars,trim(r.zip_sha256) AS digest,trim(r.sequence_sha256) AS seq,r.zip_bytes,r.bars,coalesce(r.receipt_kind,'NATIVE_ZIP') AS receipt_kind FROM cj_binance_um_archive_queue q JOIN cj_binance_um_receipts r USING(archive_key) WHERE q.archive_key=$1",[j.key]);
 const r=q.rows[0];need(q.rowCount===1&&checkScope(r,j)&&(!expected||(r.digest===expected.digest&&r.seq===expected.seq&&r.receipt_kind===expected.receipt_kind)),'BASELINE_RECEIPT_SCOPE');
 const p=await replayCanonicalBinanceReceipt(db,j,r);
 const c=await db.query("SELECT open_ms,open_price,high_price,low_price,close_price,volume,trim(candle_sha256) AS fingerprint,archive_key FROM cj_binance_um_candles WHERE symbol=$1 AND timeframe=$2 AND open_ms>=$3 AND open_ms<$4 ORDER BY open_ms LIMIT $5",[j.symbol,j.timeframe,j.startMs,j.endMs,j.bars+1]);
 need(c.rows.every(x=>x.archive_key===j.key),'BASELINE_ARCHIVE_OWNER');
 const v=verifyAuditRows(c.rows,{...j,exchange:'BINANCE_UM'},p.rows);
 need(v.verifiedBars===j.bars&&v.excludedBars===0&&v.sequenceSha256===r.seq,'BASELINE_RECEIPT_SEQUENCE');
 return {rows:c.rows,digest:r.digest,sequenceSha256:r.seq,kind:r.receipt_kind};
}
async function sourceManifest(db,c){
 const q=await db.query("SELECT q.archive_key,q.status,q.protocol,q.symbol,q.timeframe,q.start_ms,q.end_ms,q.bars AS target_bars,trim(r.zip_sha256) AS digest,trim(r.sequence_sha256) AS seq,r.bars,coalesce(r.receipt_kind,'NATIVE_ZIP') AS receipt_kind FROM cj_binance_um_archive_queue q JOIN cj_binance_um_receipts r USING(archive_key) WHERE q.symbol=$1 AND q.timeframe=$2 ORDER BY q.start_ms",[c.symbol,c.timeframe]);
 need(q.rowCount===c.archives.length&&q.rows.every((r,i)=>r.archive_key===c.archives[i].key&&checkScope(r,c.archives[i])),'BASELINE_MANIFEST_SCOPE');
 return q.rows.map(r=>({key:r.archive_key,digest:r.digest,seq:r.seq,receipt_kind:r.receipt_kind}));
}
// Use only the previously verified Binance-side matched Daily report's frozen
// research precision. This is NOT a claim of native historical Binance tick size.
async function btcPrecision(db){
 const q=await db.query("SELECT trim(report_sha256) AS sha,report_gzip,raw_bytes,trim(binance_sha) AS binance_sha FROM cj_l6_cross_exchange_reports WHERE symbol='BTCUSDT' AND timeframe='1d' AND engine_version='CJ_L6_MATCHED_EXCHANGE_DAILY_V1'");
 need(q.rowCount===1,'BASELINE_BTC_PRECISION_EVIDENCE');
 const r=q.rows[0],raw=gunzipSync(r.report_gzip,{maxOutputLength:16*1048576});
 need(raw.length===Number(r.raw_bytes)&&sha(raw)===r.sha,'BASELINE_PRECISION_SHA');
 const p=JSON.parse(raw);need(p.protocol==='CJ_L6_MATCHED_EXCHANGE_DAILY_V1'&&p.symbol==='BTCUSDT'&&p.timeframe==='1d'&&p.noTuning===true&&p.binance?.sourceSequenceSha256===r.binance_sha&&p.binance?.priceStep===p.priceStep&&Number.isFinite(p.priceStep)&&p.priceStep>0&&p.priceStep<=10000&&p.priceStepPolicy==='SAME_ARCHIVED_BITUNIX_RESEARCH_STEP_ON_BOTH_NOT_BINANCE_NATIVE_TICK','BASELINE_PRECISION_SCOPE');
 return {priceStep:p.priceStep,policy:'FROZEN_BTC_MATCHED_RESEARCH_STEP_NOT_BINANCE_NATIVE_TICK',evidenceSha256:r.sha};
}
// Deterministic observed decimal grid, not the native historical exchange tick.
 // Use at most the first 160 confirmed 15m bars, before evaluated signals.
 export function observedPriceStep(rows){
  need(Array.isArray(rows)&&rows.length>0&&rows.length<=160,'BASELINE_PRICE_SAMPLE');
  let decimals=0;
  for(const r of rows)for(const k of ['open_price','high_price','low_price','close_price']){
   const v=Number(r[k]);need(Number.isFinite(v)&&v>0,'BASELINE_PRICE_SAMPLE');
   const [m,e='0']=String(v).toLowerCase().split('e');
   decimals=Math.max(decimals,Math.max(0,(m.split('.')[1]?.length??0)-Number(e)));
  }
  need(Number.isInteger(decimals)&&decimals<=12,'BASELINE_PRICE_DECIMALS');
  return 10**(-decimals);
 }
 async function precisionFor(db,c,cases,btc){
  if(c.symbol==='BTCUSDT')return btc;
  const first=cases.find(p=>p.symbol===c.symbol&&p.timeframe==='15m')?.archives[0];need(first,'BASELINE_PRICE_ARCHIVE');
  const a=await readCanonicalArchive(db,first),sample=a.rows.slice(0,160);
  need(sample.length>0,'BASELINE_PRICE_SAMPLE');
  return {priceStep:observedPriceStep(sample),policy:'FIRST_160_VERIFIED_15M_OBSERVED_DECIMAL_GRID_NOT_NATIVE_TICK',evidenceSha256:a.digest,sourceSequenceSha256:a.sequenceSha256,archiveKey:first.key,sampleBars:sample.length};
 }
 export function remainingCases(cases,done){
  return cases.filter(c=>!done.has(c.symbol+'|'+c.timeframe)).sort((a,b)=>['1d','4h','1h','30m','15m'].indexOf(a.timeframe)-['1d','4h','1h','30m','15m'].indexOf(b.timeframe)||a.cohort-b.cohort||a.symbol.localeCompare(b.symbol));
 }
 async function init(db){
 await db.query("CREATE TABLE IF NOT EXISTS cj_binance_baseline_reports (id char(64) PRIMARY KEY,protocol text NOT NULL,symbol text NOT NULL,timeframe text NOT NULL,start_ms bigint NOT NULL,end_ms bigint NOT NULL,source_manifest_sha char(64) NOT NULL,source_sequence_sha char(64) NOT NULL,report_sha char(64) NOT NULL,report_gzip bytea NOT NULL,raw_bytes integer NOT NULL,created_at timestamptz NOT NULL DEFAULT now())");
 await db.query("CREATE TABLE IF NOT EXISTS cj_binance_baseline_signal_pages (id char(64) NOT NULL REFERENCES cj_binance_baseline_reports(id) DEFERRABLE INITIALLY DEFERRED,page_no integer NOT NULL,archive_key text NOT NULL,page_sha char(64) NOT NULL,raw_bytes integer NOT NULL,events integer NOT NULL,body_gzip bytea NOT NULL,PRIMARY KEY(id,page_no))");
}
function decoded(r,body='report_gzip',digest='sha'){
 const raw=gunzipSync(r[body],{maxOutputLength:16*1048576});need(raw.length===Number(r.raw_bytes)&&sha(raw)===r[digest],'BASELINE_READBACK_SHA');return JSON.parse(raw);
}
async function existing(db,id,c,sourceManifestSha,version=VERSION){
 const q=await db.query("SELECT trim(report_sha) AS sha,report_gzip,raw_bytes,trim(source_manifest_sha) AS manifest,trim(source_sequence_sha) AS seq FROM cj_binance_baseline_reports WHERE id=$1",[id]);
 if(!q.rowCount)return null;const r=q.rows[0],p=decoded(r);need(q.rowCount===1&&p.id===id&&p.protocol===version&&p.planSha256===PLAN_SHA&&p.engineSha256===(version===PILOT_VERSION?PILOT_ENGINE_SHA:ENGINE_SHA)&&p.symbol===c.symbol&&p.timeframe===c.timeframe&&p.startMs===c.startMs&&p.endMs===c.endMs&&p.bars===c.bars&&p.sourceManifestSha256===sourceManifestSha&&r.manifest===sourceManifestSha&&p.sourceSequenceSha256===r.seq&&p.noTrainingExport===true&&p.pages.length===c.archives.length,'BASELINE_EXISTING_SCOPE');
 const s=await db.query("SELECT page_no,archive_key,trim(page_sha) AS sha,raw_bytes,events FROM cj_binance_baseline_signal_pages WHERE id=$1 ORDER BY page_no",[id]);
 need(s.rowCount===p.pages.length&&s.rows.every((x,i)=>x.page_no===i&&x.archive_key===p.pages[i].archiveKey&&x.sha===p.pages[i].sha&&Number(x.events)===p.pages[i].events&&Number(x.raw_bytes)===p.pages[i].rawBytes),'BASELINE_EXISTING_PAGES');
 return {id,reportSha256:r.sha,bars:p.bars,counts:p.counts,pages:p.pages.length};
}
export async function runBinanceBaselineCampaign(pool,{approvedCampaign=false}={}){
 if(!approvedCampaign)return {status:'BASELINE_CAMPAIGN_DISABLED',noTrading:true};
 const client=await pool.connect();let committed=false;
 try{
  guard();await capacity(client);await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  const l=await client.query("SELECT pg_try_advisory_xact_lock(19428061,20261206) AS acquired");if(!l.rows[0].acquired)return {status:'BASELINE_BUSY',noTrading:true};
  const q=await client.query("SELECT protocol,status,count(*)::int AS n,sum(bars)::bigint AS bars FROM cj_binance_um_archive_queue GROUP BY protocol,status");
  const expected=[[PROTOCOL,1775,1280806],[EXPANSION_PROTOCOL,2075,1597750],[COHORT3_PROTOCOL,2075,1597750]];
  if(q.rowCount!==3||!expected.every(([p,n,b])=>q.rows.some(r=>r.protocol===p&&r.status==='VERIFIED'&&Number(r.n)===n&&Number(r.bars)===b)))return {status:'BASELINE_AWAITING_COMPLETE_BINANCE',noTrading:true};
  await init(client);const btc=await btcPrecision(client),cases=campaignCases(),pilots=pilotCases(),done=new Set();
  // Reconstruct original immutable pilot IDs from exact old engine and source manifest.
  for(const c of pilots){
   const manifestSha=sha(json(await sourceManifest(client,c)));
   const id=sha(json([PILOT_VERSION,PLAN_SHA,PILOT_ENGINE_SHA,c.symbol,c.timeframe,c.startMs,c.endMs,manifestSha,btc]));
   const old=await existing(client,id,c,manifestSha,PILOT_VERSION);
   need(old,'BASELINE_REQUIRED_PILOT_RECEIPT');
   done.add(c.symbol+'|'+c.timeframe);
  }
  const saved=await client.query("SELECT trim(id) AS id,protocol,symbol,timeframe,start_ms,end_ms,trim(source_manifest_sha) AS manifest,trim(source_sequence_sha) AS seq,trim(report_sha) AS sha,report_gzip,raw_bytes FROM cj_binance_baseline_reports WHERE protocol=$1 OR protocol=$2 ORDER BY symbol,timeframe",[VERSION,PILOT_VERSION]);
  need(saved.rows.filter(r=>r.protocol===PILOT_VERSION).length===2,'BASELINE_PILOT_DUPLICATES');
  for(const r of saved.rows.filter(r=>r.protocol===VERSION)){
   const k=r.symbol+'|'+r.timeframe,c=cases.find(p=>p.symbol===r.symbol&&p.timeframe===r.timeframe),p=decoded(r);
   need(c&&!done.has(k)&&p.id===r.id&&p.protocol===VERSION&&p.planSha256===PLAN_SHA&&p.engineSha256===ENGINE_SHA&&p.symbol===c.symbol&&p.timeframe===c.timeframe&&p.startMs===c.startMs&&p.endMs===c.endMs&&p.bars===c.bars&&Number(r.start_ms)===c.startMs&&Number(r.end_ms)===c.endMs&&p.sourceManifestSha256===r.manifest&&p.sourceSequenceSha256===r.seq&&p.noTuning===true&&p.noTrainingExport===true&&p.noPromotion===true&&p.noTrading===true&&p.pages.length===c.archiveCount&&sha(json([VERSION,PLAN_SHA,ENGINE_SHA,c.symbol,c.timeframe,c.startMs,c.endMs,r.manifest,p.precision]))===r.id,'BASELINE_EXISTING_CAMPAIGN_SCOPE');
   done.add(k);
  }
  for(const c of remainingCases(cases,done)){
   guard();const precision=await precisionFor(client,c,cases,btc),manifest=await sourceManifest(client,c),manifestSha=sha(json(manifest));
   const id=sha(json([VERSION,PLAN_SHA,ENGINE_SHA,c.symbol,c.timeframe,c.startMs,c.endMs,manifestSha,precision]));
   need(!(await existing(client,id,c,manifestSha)),'BASELINE_UNEXPECTED_EXISTING_REPORT');
   need((await heldAnomalies(client,{exchange:'BINANCE_UM',...c})).length===0,'BASELINE_ACTIVE_HOLD');
   const step=VERIFIED_INTERVALS[c.timeframe],replay=createStreamingReplay({priceStep:precision.priceStep,intervalMs:step,includeState:true}),observer=createCompactPivotObserver({bars:c.bars,warmup:480,intervalMs:step}),seq=createHash('sha256'),pages=[];
   let cursor=c.startMs,rows=0,totalCompressed=0;
   for(const [i,j] of c.archives.entries()){
    guard();const a=await readCanonicalArchive(client,j,manifest[i]);const calls=[];
    for(const r of a.rows){
     const b={time:Number(r.open_ms),open:Number(r.open_price),high:Number(r.high_price),low:Number(r.low_price),close:Number(r.close_price),volume:Number(r.volume)};
     need(b.time===cursor,'BASELINE_CURSOR');seq.update(r.fingerprint+'\n');const x=replay.consume(b);observer.consume(b,x.events);
     if(CHANNELS.some(ch=>x.events[ch].length))calls.push({index:rows,time:b.time,events:x.events,state:x.state});
     cursor+=step;rows++;
    }
    const events=calls.reduce((n,x)=>n+CHANNELS.reduce((s,ch)=>s+x.events[ch].length,0),0),page={protocol:VERSION,id,pageNo:i,archiveKey:j.key,startMs:j.startMs,endMs:j.endMs,sourceSequenceSha256:a.sequenceSha256,events,calls,noTrainingExport:true};
    const raw=Buffer.from(json(page)),z=gzipSync(raw,{level:6}),digest=sha(raw);need(raw.length<=16*1048576,'BASELINE_PAGE_LIMIT');totalCompressed+=z.length;await capacity(client,totalCompressed);
    await client.query("INSERT INTO cj_binance_baseline_signal_pages(id,page_no,archive_key,page_sha,raw_bytes,events,body_gzip) VALUES($1,$2,$3,$4,$5,$6,$7)",[id,i,j.key,digest,raw.length,events,z]);
    const chk=await client.query("SELECT trim(page_sha) AS sha,raw_bytes,body_gzip FROM cj_binance_baseline_signal_pages WHERE id=$1 AND page_no=$2",[id,i]);
    need(chk.rowCount===1&&chk.rows[0].sha===digest&&decoded(chk.rows[0],'body_gzip').id===id,'BASELINE_PAGE_READBACK');
    pages.push({archiveKey:j.key,sha:digest,rawBytes:raw.length,events});
   }
   guard();const x=replay.finish(),pivots=observer.finish(),sourceSequenceSha256=seq.digest('hex');
   need(rows===c.bars&&x.bars===c.bars&&cursor===c.endMs&&CHANNELS.every(ch=>pivots.channels[ch].events===x.counts[ch])&&pages.reduce((n,p)=>n+p.events,0)===Object.values(x.counts).reduce((s,n)=>s+n,0),'BASELINE_FINAL_COUNTS');
   const report={protocol:VERSION,status:'BINANCE_FROZEN_BASELINE_VERIFIED',id,exchange:'BINANCE_UM',symbol:c.symbol,timeframe:c.timeframe,startMs:c.startMs,endMs:c.endMs,bars:rows,planSha256:PLAN_SHA,engine:ENGINE,engineSha256:ENGINE_SHA,sourceManifestSha256:manifestSha,sourceSequenceSha256,precision,counts:x.counts,eventSha256:x.eventSha256,pivots,pages,scope:'FULL_AVAILABLE_PERIOD_DESCRIPTIVE_ORIGINALS_ONLY',warmupBars:480,holdoutPolicy:'ALL_PREVIOUS_HOLDOUTS_LOCKED_NO_TRAINING_EXPORT_NO_NEW_SPLIT_APPROVED',frankChannels:['frank_cross','frank_divergence'],indicatorCount:5,noSyntheticBars:true,noTrainingExport:true,noTuning:true,noTrading:true,noPromotion:true,paidCalls:0};
   const raw=Buffer.from(json(report)),z=gzipSync(raw,{level:6}),digest=sha(raw);await capacity(client,z.length+totalCompressed);
   await client.query("INSERT INTO cj_binance_baseline_reports(id,protocol,symbol,timeframe,start_ms,end_ms,source_manifest_sha,source_sequence_sha,report_sha,report_gzip,raw_bytes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",[id,VERSION,c.symbol,c.timeframe,c.startMs,c.endMs,manifestSha,sourceSequenceSha256,digest,z,raw.length]);
   const verified=await existing(client,id,c,manifestSha);need(verified?.reportSha256===digest,'BASELINE_REPORT_READBACK');
   await client.query('COMMIT');committed=true;
   return {status:report.status,symbol:c.symbol,timeframe:c.timeframe,bars:rows,indicatorCount:5,counts:x.counts,pages:pages.length,reportSha256:digest,sourceSequenceSha256,priceStep:precision.priceStep,precisionPolicy:precision.policy,readerReplayVerified:true,phase:'FULL_ORIGINAL_CAMPAIGN',completedPairs:done.size+1,targetPairs:75,completedConfigurations:(done.size+1)*5,targetConfigurations:375,noTrainingExport:true,noTrading:true,noPromotion:true,paidCalls:0};
  }
  await client.query('COMMIT');committed=true;return {status:'BINANCE_BASELINE_CAMPAIGN_COMPLETE',completedPairs:75,targetPairs:75,completedConfigurations:375,targetConfigurations:375,priorPilotPairsPreserved:2,noTrainingExport:true,noTrading:true,noPromotion:true};
 }catch(e){if(['BASELINE_PAUSED_MEMORY','BASELINE_PAUSED_STORAGE'].includes(e.message))return {status:e.message,noTrading:true};throw e;}
 finally{if(!committed)try{await client.query('ROLLBACK')}catch{}client.release();}
}
