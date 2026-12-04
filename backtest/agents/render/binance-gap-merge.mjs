/* Staged, lossless merge of official Binance files. Canonical receipts are
 * single-ZIP receipts; do not pretend a composite is a native monthly ZIP. */
import {createHash} from 'node:crypto';
import {planArchives,downloadArchiveBytes,extractCsv,PROTOCOL,EXPANSION_PROTOCOL,COHORT3_PROTOCOL} from './binance-library.mjs';
import {inspectCsv} from './binance-gap-diagnostic.mjs';
import {VERIFIED_INTERVALS} from '../research-batch.mjs';
import {storageState} from './storage-policy.mjs';
import {repairScope,repairProtocol,XRP_KEYS,XRP_MERGE_VERSION,DEC04_KEYS,DEC04_MERGE_VERSION,requireRepairProof} from './binance-xrp-repair-scope.mjs';
export const VERSION='CJ_BINANCE_SOL_COMPOSITE_V1';
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(v,m)=>{if(!v)throw Error(m)};
const iso=t=>new Date(t).toISOString().slice(0,10),DAY=86400000;
export function parseCompositeSource(j,source){
 need(sha(source.zip)===source.digest&&(!j.expectedSha||j.expectedSha===source.digest),'MERGE_SOURCE_SHA');
 const csv=extractCsv(source.zip,j.key.split('/').at(-1).replace(/\.zip$/,'.csv'));
 const check=inspectCsv(j,csv);need(check.issueCount===0,'MERGE_INVALID_SOURCE');
 const rows=new Map();
 for(const [i,line] of csv.trimEnd().split(/\r?\n/).entries()){
  const a=line.split(',');if(i===0&&['open_time','Open time','openTime'].includes(a[0]))continue;
  const t=Number(a[0]);if(t>=j.startMs&&t<j.endMs)rows.set(t,a);
 }
 return {rows,check};
}
export function dailyJob(j,date){
 const start=Date.parse(date+'T00:00:00Z'),step=VERIFIED_INTERVALS[j.timeframe],startMs=Math.max(start,j.startMs),endMs=Math.min(start+DAY,j.endMs);
 need(Number.isSafeInteger(start)&&startMs<endMs,'MERGE_DAILY_SCOPE');
 return {key:'data/futures/um/daily/klines/'+j.symbol+'/'+j.timeframe+'/'+j.symbol+'-'+j.timeframe+'-'+date+'.zip',symbol:j.symbol,timeframe:j.timeframe,startMs,endMs,bars:(endMs-startMs)/step,archiveStart:start,archiveEnd:start+DAY,expectedSha:null};
}
export function mergeRows(j,monthly,daily){
 const step=VERIFIED_INTERVALS[j.timeframe],rows=new Map(monthly),provenance=new Map([...monthly.keys()].map(t=>[t,j.key]));
 for(const {job,rows:dayRows} of daily){
  need(job.symbol===j.symbol&&job.timeframe===j.timeframe&&job.startMs>=j.startMs&&job.endMs<=j.endMs,'MERGE_SOURCE_SCOPE');
  for(const [t,a] of dayRows){
   need(t>=job.startMs&&t<job.endMs,'MERGE_DAY_RANGE');
   if(rows.has(t)){need(JSON.stringify(rows.get(t))===JSON.stringify(a),'MERGE_OVERLAP_CONFLICT');continue;}
   rows.set(t,a);provenance.set(t,job.key);
  }
 }
 const ordered=[];
 for(let t=j.startMs;t<j.endMs;t+=step){need(rows.has(t),'MERGE_REMAINING_GAP');const a=rows.get(t),[o,h,l,c,v]=a.slice(1,6).map(Number);
  need(Number(a[0])===t&&[o,h,l,c,v].every(Number.isFinite)&&Math.min(o,l,c)>0&&h>=Math.max(o,c)&&l<=Math.min(o,c)&&v>=0,'MERGE_ROW_INTEGRITY');
  ordered.push({open_ms:t,open:o,high:h,low:l,close:c,volume:v,candle_sha256:sha(JSON.stringify(['BINANCE_UM',j.symbol,j.timeframe,t,o,h,l,c,v])),sourceKey:provenance.get(t)});
 }
 need(ordered.length===j.bars&&rows.size===j.bars,'MERGE_COUNT');
 const seq=createHash('sha256');for(const r of ordered)seq.update(r.candle_sha256+'\n');
 return {rows:ordered,sequenceSha256:seq.digest('hex'),recoveredBars:ordered.length-monthly.size};
}
export async function buildComposite(j,{fetchImpl=fetch,download=downloadArchiveBytes}={}){
 need(repairScope(j,repairProtocol(j)),'MERGE_SCOPE');
 const m=await download(j,fetchImpl),parsed=parseCompositeSource(j,m),dates=parsed.check.missingDays;
 need(dates.length<=3,'MERGE_TOO_MANY_DAYS');
 const sources=[{job:j,...m}],daily=[];
 for(const date of dates){
  const job=dailyJob(j,date),data=await download(job,fetchImpl),p=parseCompositeSource(job,data);need(p.check.missing.length===0,'MERGE_DAILY_INCOMPLETE');sources.push({job,...data});daily.push({job,rows:p.rows});
 }
 const merged=mergeRows(j,parsed.rows,daily);
 requireRepairProof(j,sources.map(s=>({key:s.job.key,sha256:s.digest})),merged);
 return {sources,...merged};
}
export async function runBinanceGapMerge(db,{env=process.env,fetchImpl=fetch,protocol=PROTOCOL}={}){
 need([PROTOCOL,EXPANSION_PROTOCOL,COHORT3_PROTOCOL].includes(protocol),'MERGE_PROTOCOL');
 if(env.CJ_BINANCE_GAP_MERGE_ENABLED!=='1')return {status:'MERGE_DISABLED'};
 if(process.memoryUsage().rss>280*1048576)return {status:'PAUSED_MEMORY'};
 const cap=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');if(storageState(Number(cap.rows[0]?.bytes)).warning)return {status:'PAUSED_STORAGE'};
 await db.query("CREATE TABLE IF NOT EXISTS cj_binance_gap_composites (id char(64) PRIMARY KEY,archive_key text UNIQUE NOT NULL,status text NOT NULL,report text,report_sha256 char(64),created_at timestamptz NOT NULL DEFAULT now())");
 await db.query("CREATE TABLE IF NOT EXISTS cj_binance_gap_composite_sources (id char(64) NOT NULL REFERENCES cj_binance_gap_composites(id),source_key text NOT NULL,zip_sha256 char(64) NOT NULL,zip_bytes bytea NOT NULL,PRIMARY KEY(id,source_key))");
 const q=await db.query("SELECT archive_key,symbol,timeframe,start_ms,end_ms,bars FROM cj_binance_um_archive_queue WHERE protocol=$1 AND symbol=ANY($2::text[]) AND ($1=$3 OR archive_key=ANY($4::text[])) AND status IN ('RETRY','BLOCKED') AND error='ARCHIVE_TARGET_GAP' ORDER BY priority",[protocol,protocol===PROTOCOL?['SOLUSDT']:protocol===EXPANSION_PROTOCOL?['XRPUSDT']:['LTCUSDT','TRXUSDT'],PROTOCOL,protocol===COHORT3_PROTOCOL?DEC04_KEYS:XRP_KEYS]);
 const jobs=new Map(planArchives(protocol).map(j=>[j.key,j]));
 for(const x of q.rows){
  const j=jobs.get(x.archive_key);need(j&&j.symbol===x.symbol&&j.timeframe===x.timeframe&&j.startMs===Number(x.start_ms)&&j.endMs===Number(x.end_ms)&&j.bars===Number(x.bars),'MERGE_QUEUE_SCOPE');
  if(!repairScope(j,protocol))continue;
  const version=protocol===PROTOCOL?VERSION:protocol===EXPANSION_PROTOCOL?XRP_MERGE_VERSION:DEC04_MERGE_VERSION;
  const id=sha(JSON.stringify([version,j.key]));
  const claim=await db.query("INSERT INTO cj_binance_gap_composites(id,archive_key,status) VALUES($1,$2,'PROBING') ON CONFLICT DO NOTHING RETURNING id",[id,j.key]);if(!claim.rowCount)continue;
  let composite;
  try{composite=await buildComposite(j,{fetchImpl});}
  catch(e){const report={version,id,key:j.key,status:'MERGE_BLOCKED',reason:String(e.message).slice(0,160),noCanonicalWrites:true};const raw=JSON.stringify(report);await db.query("UPDATE cj_binance_gap_composites SET status='BLOCKED',report=$2,report_sha256=$3 WHERE id=$1 AND status='PROBING'",[id,raw,sha(raw)]);return report;}
  const c=await db.connect();
  try{
   await c.query('BEGIN');
   const size=await c.query('SELECT pg_database_size(current_database())::bigint AS bytes');
   need(!storageState(Number(size.rows[0]?.bytes),undefined,composite.sources.reduce((n,s)=>n+s.zip.length,0)+1000000).warning,'MERGE_CAPACITY');
   for(const s of composite.sources)await c.query("INSERT INTO cj_binance_gap_composite_sources(id,source_key,zip_sha256,zip_bytes) VALUES($1,$2,$3,$4)",[id,s.job.key,s.digest,s.zip]);
   const read=await c.query("SELECT source_key,trim(zip_sha256) AS sha,zip_bytes FROM cj_binance_gap_composite_sources WHERE id=$1",[id]);
   need(read.rowCount===composite.sources.length,'MERGE_READBACK_COUNT');
   const replay=composite.sources.map(s=>{const r=read.rows.find(v=>v.source_key===s.job.key);need(r&&r.sha===s.digest&&sha(r.zip_bytes)===r.sha,'MERGE_READBACK_SHA');return {job:s.job,...parseCompositeSource(s.job,{zip:r.zip_bytes,digest:r.sha})};});
   const again=mergeRows(j,replay[0].rows,replay.slice(1));
   need(again.sequenceSha256===composite.sequenceSha256&&JSON.stringify(again.rows)===JSON.stringify(composite.rows),'MERGE_REPLAY');
   const report={version,id,key:j.key,status:'COMPOSITE_VERIFIED_STAGED',symbol:j.symbol,timeframe:j.timeframe,bars:j.bars,recoveredBars:again.recoveredBars,sequenceSha256:again.sequenceSha256,provenanceSha256:sha(JSON.stringify(again.rows.map(r=>[r.open_ms,r.sourceKey]))),sources:composite.sources.map(s=>({key:s.job.key,sha256:s.digest,bytes:s.zip.length})),noSyntheticBars:true,noCanonicalWrites:true,noRetryReset:true,noTrading:true};
   const raw=JSON.stringify(report),digest=sha(raw);
   const save=await c.query("UPDATE cj_binance_gap_composites SET status='VERIFIED_STAGED',report=$2,report_sha256=$3 WHERE id=$1 AND status='PROBING'",[id,raw,digest]);need(save.rowCount===1,'MERGE_SAVE');
   const back=await c.query('SELECT report,trim(report_sha256) AS sha FROM cj_binance_gap_composites WHERE id=$1',[id]);need(back.rowCount===1&&back.rows[0].sha===digest&&sha(back.rows[0].report)===digest,'MERGE_REPORT_READBACK');
   await c.query('COMMIT');return {...report,reportSha256:digest};
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 }
 return {status:'MERGE_NO_NEW_WORK',unresolved:q.rowCount,noCanonicalWrites:true};
}
