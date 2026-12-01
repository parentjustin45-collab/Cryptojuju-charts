/* Explicit, bounded short-segment detail archive. Reuses the original feature
 * visitor, exact pivot classifier and immutable segment codec. Evaluation only.
 * Not a scheduler hook; long detail segments deliberately deferred. */
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {visitStateFeatures} from './historical-state-diagnostics.mjs';
import {classifySegmentPivots} from './historical-segmented-pivots.mjs';
import {verifySegmentCandles} from './historical-segmented-replay.mjs';
import {buildAuditedSegmentManifest} from './historical-segmented-input.mjs';
import {streamArchiveIdentity,verifyCachedStreamReport} from './historical-segmented-stream-archive.mjs';
import {encodeVerifiedReport,verifyArchive,readSegmentArchive,insertSegmentArchive} from './historical-segmented-archive.mjs';
import {heldAnomalies} from './historical-anomaly-registry.mjs';
import {CHANNELS} from './state-pivot-observer.mjs';
import {PROTOCOL} from './prospective-validation.mjs';
import {storageBudget,storageState} from './storage-policy.mjs';
export const VERSION='CJ_SEGMENT_STATE_DETAIL_V1',MAX_BARS=2500,PAGE_ROWS=128,MAX_BYTES=512*1024;
const sha=x=>createHash('sha256').update(x).digest('hex'),jsonHash=x=>sha(JSON.stringify(x)),need=(v,m)=>{if(!v)throw Error(m)};
const sealed=body=>({...body,reportSha256:jsonHash(body)});
const identity=(parent,kind,ch=null,page=null)=>JSON.stringify([VERSION,parent.reportSha256,kind,ch,page]);
const base=parent=>({protocol:VERSION,parentReportSha256:parent.reportSha256,manifestSha256:parent.manifestSha256,segmentIndex:parent.segmentIndex,scope:'RETROSPECTIVE_EVALUATION_ONLY',noTrainingExport:true,noTrading:true,noPromotion:true});
export function buildStateDetailPages(bars,parent,guard=()=>{}){
 need(parent.noTrainingExport===true&&parent.scope==='FROZEN_RETROSPECTIVE_DESCRIPTIVE_ONLY'&&bars.length===parent.segment.bars&&bars.length<=MAX_BARS&&bars.length>PROTOCOL.warmupBars+30,'STATE_DETAIL_SCOPE');
 const events={},features={};
 visitStateFeatures(bars,parent.priceStep,(ch,actual,feature)=>{
  guard();actual.sort((a,b)=>a.time-b.time);
  const h=createHash('sha256');for(const e of actual)h.update(JSON.stringify(e)+'\n');
  need(actual.length===parent.counts[ch+'|original']&&h.digest('hex')===parent.eventSha256[ch+'|original'],'STATE_DETAIL_EVENT_PARITY_'+ch);
  events[ch]=actual;features[ch]=feature;
 });
 const pivots=classifySegmentPivots(bars,events,{warmup:PROTOCOL.warmupBars}),positions=new Map(bars.map((b,i)=>[b.time,i]));
 const pages=[],counts={};
 for(const ch of CHANNELS){
  guard();const p=pivots.channels[ch];
  need(JSON.stringify(p.counts)===JSON.stringify(parent.pivotDiagnostics.channels[ch]),'STATE_DETAIL_PIVOT_PARITY');
  counts[ch]=p.labels.length;
  for(let offset=0;offset<p.labels.length;offset+=PAGE_ROWS){
   const labels=p.labels.slice(offset,offset+PAGE_ROWS).map(l=>{
    const i=positions.get(l.time),s=l.side==='long'?1:-1;
    const snapshots=[-2,-1,0].map(d=>({offset:d,time:bars[i+d].time,values:Object.fromEntries(Object.entries(features[ch](i+d,s)).map(([k,v])=>[k,Number.isFinite(v)?v:null]))}));
    return {...l,snapshots};
   });
   const page=offset/PAGE_ROWS,body=sealed({...base(parent),kind:'PAGE',channel:ch,page,labels});
   pages.push(encodeVerifiedReport(body,identity(parent,'PAGE',ch,page),{maxBytes:MAX_BYTES}));
  }
 }
 return {pages,index:encodeVerifiedReport(sealed({...base(parent),kind:'INDEX',counts,pages:pages.map(p=>({id:p.id,reportSha256:p.reportSha256}))}),identity(parent,'INDEX'),{maxBytes:MAX_BYTES})};
}
function readVerified(row,id,expectedIdentity=null){
 need(row&&sha(row.identity)===id&&(!expectedIdentity||row.identity===expectedIdentity)&&Number(row.raw_bytes)>0&&Number(row.raw_bytes)<=MAX_BYTES&&Buffer.isBuffer(row.report_gzip)&&row.report_gzip.length<=MAX_BYTES+65536,'STATE_DETAIL_CACHE_SCOPE');
 const raw=gunzipSync(row.report_gzip,{maxOutputLength:MAX_BYTES});
 need(raw.length===Number(row.raw_bytes)&&sha(raw)===row.archive_sha,'STATE_DETAIL_CACHE_SHA');
 const report=JSON.parse(raw),encoded=encodeVerifiedReport(report,row.identity,{maxBytes:MAX_BYTES});
 return verifyArchive(row,encoded);
}
export async function readIndex(db,parent){
 const id=sha(identity(parent,'INDEX')),q=await readSegmentArchive(db,id);
 if(!q.rowCount)return null;
 const index=readVerified(q.rows[0],id,identity(parent,'INDEX'));
 need(index.kind==='INDEX'&&index.parentReportSha256===parent.reportSha256&&index.noTrainingExport===true&&Array.isArray(index.pages)&&index.pages.length<=250,'STATE_DETAIL_INDEX');
 const counts=Object.fromEntries(CHANNELS.map(ch=>[ch,0])),ord=Object.fromEntries(CHANNELS.map(ch=>[ch,0]));
 for(const p of index.pages){
  const q=await readSegmentArchive(db,p.id);need(q.rowCount===1,'STATE_DETAIL_PAGE_MISSING');
  const r=readVerified(q.rows[0],p.id);
  need(r.kind==='PAGE'&&r.parentReportSha256===parent.reportSha256&&r.noTrainingExport===true&&CHANNELS.includes(r.channel)&&r.reportSha256===p.reportSha256&&sha(identity(parent,'PAGE',r.channel,r.page))===p.id&&r.page===ord[r.channel]++&&Array.isArray(r.labels)&&r.labels.length>0&&r.labels.length<=PAGE_ROWS,'STATE_DETAIL_PAGE_SCOPE');
  counts[r.channel]+=r.labels.length;
 }
 need(CHANNELS.every(ch=>counts[ch]===index.counts[ch]&&counts[ch]===parent.pivotDiagnostics.channels[ch].eligible+parent.pivotDiagnostics.channels[ch].missed),'STATE_DETAIL_COUNT');
 return {id,reportSha256:index.reportSha256,pages:index.pages.length,counts,noTrainingExport:true,noTrading:true};
}
export async function archiveVerifiedStateDetails(pool,m,opts={}){
 const x=streamArchiveIdentity(m,{...opts,mode:'frozen'}),env=opts.env??process.env;
 if(x.segment.bars>MAX_BARS)return {status:'STATE_DETAIL_DEFERRED_LONG_SEGMENT',limit:MAX_BARS,noTrading:true};
 if(x.segment.bars<=PROTOCOL.warmupBars+30)return {status:'STATE_DETAIL_INSUFFICIENT_CONTEXT',noTrading:true};
 const guard=()=>need(process.memoryUsage().rss<240*1048576,'STATE_DETAIL_MEMORY');
 if(process.memoryUsage().rss>=220*1048576)return {status:'STATE_DETAIL_PAUSED_MEMORY',noTrading:true};
 const db=await pool.connect();
 try{
  await db.query('BEGIN');await db.query("SET LOCAL statement_timeout='60s'");
  const holds=()=>heldAnomalies(db,{exchange:m.exchange,symbol:m.symbol,timeframe:m.timeframe,startMs:x.segment.startMs,endMs:x.segment.endMs});
  need(!(await holds()).length,'STATE_DETAIL_NEW_HOLD');
  const tableCheck=await db.query("SELECT to_regclass('cj_segmented_historical_reports') AS archive");
  if(!tableCheck.rows[0].archive){await db.query('ROLLBACK');return {status:'STATE_DETAIL_PARENT_REQUIRED',noTrading:true};}
  const q=await readSegmentArchive(db,x.id);
  if(!q.rowCount){await db.query('ROLLBACK');return {status:'STATE_DETAIL_PARENT_REQUIRED',noTrading:true};}
  const parent=verifyCachedStreamReport(q.rows[0],m,{...opts,mode:'frozen'});
  const lock=await db.query('SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS locked',[sha(identity(parent,'INDEX'))]);
  if(!lock.rows[0]?.locked){await db.query('ROLLBACK');return {status:'STATE_DETAIL_BUSY',noTrading:true};}
  const existing=await readIndex(db,parent);
  if(existing){need(!(await holds()).length,'STATE_DETAIL_NEW_HOLD');await db.query('COMMIT');return {status:'STATE_DETAIL_ALREADY_VERIFIED',...existing};}
  const budget=storageBudget(env),size=async()=>Number((await db.query('SELECT pg_database_size(current_database())::bigint AS bytes')).rows[0].bytes);
  need(!storageState(await size(),budget).warning,'STATE_DETAIL_STORAGE');
  const s=x.segment,bars=[],table=m.exchange==='BINANCE_UM'?'cj_binance_um_candles':'cj_historical_candles';
  for(let cursor=s.startMs;cursor<s.endMs;){
   guard();const n=Math.min(500,(s.endMs-cursor)/m.intervalMs);
   const rows=(await db.query('SELECT open_ms,open_price,high_price,low_price,close_price,volume FROM '+table+' WHERE symbol=$1 AND timeframe=$2 AND open_ms >=$3 AND open_ms<$4 ORDER BY open_ms LIMIT $5',[m.symbol,m.timeframe,cursor,s.endMs,n])).rows;
   need(rows.length===n,'STATE_DETAIL_SOURCE_GAP');
   for(const r of rows){bars.push({time:Number(r.open_ms),open:Number(r.open_price),high:Number(r.high_price),low:Number(r.low_price),close:Number(r.close_price),volume:Number(r.volume)});cursor+=m.intervalMs;}
  }
  verifySegmentCandles(m,s,bars);
  const {pages,index}=buildStateDetailPages(bars,parent,guard);guard();
  need(pages.length<=250&&!storageState(await size(),budget,[...pages,index].reduce((n,p)=>n+p.gzip.length*3+65536,0)).warning,'STATE_DETAIL_STORAGE');
  for(const p of [...pages,index]){guard();await insertSegmentArchive(db,p);const back=await readSegmentArchive(db,p.id);need(back.rowCount===1,'STATE_DETAIL_WRITE');verifyArchive(back.rows[0],p);}
  const receipt=await readIndex(db,parent);need(receipt&&!(await holds()).length,'STATE_DETAIL_FINAL_VERIFY');
  await db.query('COMMIT');return {status:'STATE_DETAIL_ARCHIVED_VERIFIED',...receipt};
 }catch(e){try{await db.query('ROLLBACK');}catch{}throw e;}finally{db.release();}
}
export async function archiveAuditedStateDetails(pool,{exchange,symbol,timeframe,env=process.env,...opts}={}){
 if(env.CJ_HISTORICAL_SEGMENT_STATE_DETAIL_ENABLED!=='1'||env.CJ_HISTORICAL_SEGMENTED_INPUT_ENABLED!=='1')return {status:'STATE_DETAIL_DISABLED',noTrading:true};
 const m=await buildAuditedSegmentManifest(pool,{exchange,symbol,timeframe,env});
 if(m.status!=='AUDITED_SEGMENT_MANIFEST_VERIFIED')return m;
 return archiveVerifiedStateDetails(pool,m,{...opts,env});
}
