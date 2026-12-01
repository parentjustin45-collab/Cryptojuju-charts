/* Long detail archive: transactionally publish bounded pages plus compact index.
 * Same immutable segment archive table; no scheduler, no holdout export. */
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {streamStateDetailPages,VERSION,PAGE_ROWS} from './historical-segmented-state-stream.mjs';
import {MAX_BARS} from './historical-segmented-pivot-compact.mjs';
import {MAX_BARS as SHORT_LIMIT} from './historical-segmented-state-archive.mjs';
import {CHANNELS} from './streaming-originals.mjs';
import {streamArchiveIdentity,verifyCachedStreamReport} from './historical-segmented-stream-archive.mjs';
import {buildAuditedSegmentManifest} from './historical-segmented-input.mjs';
import {encodeVerifiedReport,verifyArchive,readSegmentArchive,insertSegmentArchive} from './historical-segmented-archive.mjs';
import {heldAnomalies} from './historical-anomaly-registry.mjs';
import {storageBudget,storageState} from './storage-policy.mjs';
const MAX_BYTES=512*1024,sha=x=>createHash('sha256').update(x).digest('hex'),need=(v,m)=>{if(!v)throw Error(m)},hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const identity=(p,kind,ch=null,page=null)=>JSON.stringify([VERSION,p.reportSha256,kind,ch,page]);
const base=p=>({protocol:VERSION,parentReportSha256:p.reportSha256,manifestSha256:p.manifestSha256,segmentIndex:p.segmentIndex,scope:'RETROSPECTIVE_EVALUATION_ONLY',noTrainingExport:true,noTrading:true,noPromotion:true});
const encode=(body,id)=>encodeVerifiedReport({...body,reportSha256:sha(JSON.stringify(body))},id,{maxBytes:MAX_BYTES});
async function read(db,id,optional=false){
 const q=await readSegmentArchive(db,sha(id));if(optional&&!q.rowCount)return null;
 need(q.rowCount===1,'STREAM_DETAIL_MISSING');const row=q.rows[0];
 need(row.identity===id&&Number(row.raw_bytes)>0&&Number(row.raw_bytes)<=MAX_BYTES&&Buffer.isBuffer(row.report_gzip)&&row.report_gzip.length<=MAX_BYTES+65536,'STREAM_DETAIL_CACHE_SCOPE');
 const raw=gunzipSync(row.report_gzip,{maxOutputLength:MAX_BYTES});need(raw.length===Number(row.raw_bytes)&&sha(raw)===row.archive_sha,'STREAM_DETAIL_CACHE_SHA');
 const report=JSON.parse(raw);return verifyArchive(row,encodeVerifiedReport(report,id,{maxBytes:MAX_BYTES}));
}
const scope=(r,p)=>Object.entries(base(p)).every(([k,v])=>r[k]===v);
export async function verifyIndex(db,p,guard=()=>need(process.memoryUsage().rss<240*1048576,'STREAM_DETAIL_MEMORY')){
 const id=identity(p,'INDEX'),r=await read(db,id,true);if(!r)return null;
 need(scope(r,p)&&r.kind==='INDEX'&&r.sequenceSha256===p.segment.sequenceSha256,'STREAM_DETAIL_INDEX_SCOPE');
 for(const ch of CHANNELS){
  const n=p.pivotDiagnostics.channels[ch].eligible+p.pivotDiagnostics.channels[ch].missed,c=r.channels?.[ch];
  need(c&&c.labels===n&&c.pages===Math.ceil(n/PAGE_ROWS)&&hex(c.digest),'STREAM_DETAIL_INDEX_COUNTS');
  const hash=createHash('sha256');let count=0,previous=null;
  for(let i=0;i<c.pages;i++){
   guard();const page=await read(db,identity(p,'PAGE',ch,i));
   need(scope(page,p)&&page.kind==='PAGE'&&page.channel===ch&&page.page===i&&Array.isArray(page.labels)&&page.labels.length===Math.min(PAGE_ROWS,n-count),'STREAM_DETAIL_PAGE_SCOPE');
   for(const l of page.labels){need(Number.isSafeInteger(l.time)&&l.time>=p.segment.startMs&&l.time<p.segment.endMs&&(!previous||l.time>=previous)&&Array.isArray(l.snapshots)&&l.snapshots.length===3&&l.snapshots.every((s,j)=>s.offset===j-2&&s.time===l.time+(j-2)*(p.segment.endMs-p.segment.startMs)/p.segment.bars),'STREAM_DETAIL_LABEL_SCOPE');previous=l.time;}
   count+=page.labels.length;hash.update(page.reportSha256+'\n');
  }
  need(count===n&&hash.digest('hex')===c.digest,'STREAM_DETAIL_INDEX_DIGEST');
 }
 return {id:sha(id),reportSha256:r.reportSha256,channels:r.channels,noTrainingExport:true,noTrading:true};
}
export async function archiveVerifiedLongStateDetails(pool,m,opts={}){
 const x=streamArchiveIdentity(m,{...opts,mode:'frozen'}),env=opts.env??process.env;
 if(x.segment.bars<=SHORT_LIMIT||x.segment.bars>MAX_BARS)return {status:'STREAM_DETAIL_OUTSIDE_LONG_SCOPE',noTrading:true};
 const guard=()=>need(process.memoryUsage().rss<240*1048576,'STREAM_DETAIL_MEMORY');
 if(process.memoryUsage().rss>=220*1048576)return {status:'STREAM_DETAIL_PAUSED_MEMORY',noTrading:true};
 const db=await pool.connect();
 try{
  await db.query('BEGIN');await db.query("SET LOCAL statement_timeout='60s'");
  const holds=()=>heldAnomalies(db,{exchange:m.exchange,symbol:m.symbol,timeframe:m.timeframe,startMs:x.segment.startMs,endMs:x.segment.endMs});
  need(!(await holds()).length,'STREAM_DETAIL_NEW_HOLD');
  if(!(await db.query("SELECT to_regclass('cj_segmented_historical_reports') AS archive")).rows[0].archive){await db.query('ROLLBACK');return {status:'STREAM_DETAIL_PARENT_REQUIRED',noTrading:true};}
  const q=await readSegmentArchive(db,x.id);if(!q.rowCount){await db.query('ROLLBACK');return {status:'STREAM_DETAIL_PARENT_REQUIRED',noTrading:true};}
  const p=verifyCachedStreamReport(q.rows[0],m,{...opts,mode:'frozen'});
  const id=identity(p,'INDEX'),lock=await db.query('SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS locked',[sha(id)]);
  if(!lock.rows[0]?.locked){await db.query('ROLLBACK');return {status:'STREAM_DETAIL_BUSY',noTrading:true};}
  const existing=await verifyIndex(db,p,guard);
  if(existing){need(!(await holds()).length,'STREAM_DETAIL_NEW_HOLD');await db.query('COMMIT');return {status:'STREAM_DETAIL_ALREADY_VERIFIED',...existing};}
  const budget=storageBudget(env),size=async()=>Number((await db.query('SELECT pg_database_size(current_database())::bigint AS bytes')).rows[0].bytes);
  const initial=await size();let reserved=0;
  need(!storageState(initial,budget).warning,'STREAM_DETAIL_STORAGE');
  const digests=Object.fromEntries(CHANNELS.map(ch=>[ch,createHash('sha256')]));
  const save=async e=>{guard();reserved+=e.gzip.length*3+65536;need(!storageState(initial,budget,reserved).warning&&!storageState(await size(),budget,e.gzip.length*3+65536).warning,'STREAM_DETAIL_STORAGE');await insertSegmentArchive(db,e);const q=await readSegmentArchive(db,e.id);need(q.rowCount===1,'STREAM_DETAIL_WRITE');verifyArchive(q.rows[0],e);};
  const out=await streamStateDetailPages(db,m,p,{pageSize:opts.pageSize??500,guard,onPage:async page=>{
   const e=encode({...base(p),kind:'PAGE',...page},identity(p,'PAGE',page.channel,page.page));await save(e);digests[page.channel].update(e.reportSha256+'\n');
  }});
  const channels=Object.fromEntries(CHANNELS.map(ch=>[ch,{labels:out.counts[ch],pages:out.pages[ch],digest:digests[ch].digest('hex')}]));
  await save(encode({...base(p),kind:'INDEX',sequenceSha256:out.sequenceSha256,channels},id));
  const receipt=await verifyIndex(db,p,guard);need(receipt&&!(await holds()).length,'STREAM_DETAIL_FINAL_VERIFY');
  await db.query('COMMIT');return {status:'STREAM_DETAIL_ARCHIVED_VERIFIED',...receipt};
 }catch(e){try{await db.query('ROLLBACK')}catch{}throw e;}finally{db.release();}
}
export async function archiveAuditedLongStateDetails(pool,{exchange,symbol,timeframe,env=process.env,...opts}={}){
 if(env.CJ_HISTORICAL_SEGMENT_STATE_STREAM_ENABLED!=='1'||env.CJ_HISTORICAL_SEGMENTED_INPUT_ENABLED!=='1')return {status:'STREAM_DETAIL_DISABLED',noTrading:true};
 const m=await buildAuditedSegmentManifest(pool,{exchange,symbol,timeframe,env});if(m.status!=='AUDITED_SEGMENT_MANIFEST_VERIFIED')return m;
 return archiveVerifiedLongStateDetails(pool,m,{...opts,env});
}
