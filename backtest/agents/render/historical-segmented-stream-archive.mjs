/* Persistent compact streaming report adapter. Uses existing segment archive
 * table/codec. One transaction advisory lock per immutable research identity.
 * A retry starts at segment beginning only if no verified committed report exists.
 * No checkpoint claims, no autonomous scheduling or training export. */
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {buildAuditedSegmentManifest} from './historical-segmented-input.mjs';
import {replayManifestSegment,verifyStreamManifest,VERSION as STREAM,EVALUATION,MAX_PIVOT_BUFFER,MAX_COMPACT_PIVOT_BARS} from './historical-segmented-stream.mjs';
import {VERSION as ORIGINAL,CHANNELS} from './streaming-originals.mjs';
import {VERSION as FROZEN,KEYS} from './streaming-frozen.mjs';
import {PROTOCOL} from './prospective-validation.mjs';
import {VERSION as PIVOTS} from './historical-segmented-pivots.mjs';
import {VERSION as COMPACT} from './historical-segmented-pivot-compact.mjs';
import {heldAnomalies} from './historical-anomaly-registry.mjs';
import {encodeVerifiedReport,verifyArchive,initializeSegmentArchive,insertSegmentArchive,readSegmentArchive} from './historical-segmented-archive.mjs';
import {storageBudget,storageState} from './storage-policy.mjs';
export const VERSION='CJ_STREAM_SEGMENT_ARCHIVE_V1',MAX_BYTES=1024*1024;
const hash=x=>createHash('sha256').update(x).digest('hex'),jsonHash=x=>hash(JSON.stringify(x)),need=(v,m)=>{if(!v)throw Error(m)},hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export function streamArchiveIdentity(m,{segmentIndex,priceStep,priceStepSource,mode='original'}={}){
 verifyStreamManifest(m);
 need(Number.isSafeInteger(segmentIndex)&&segmentIndex>=0&&segmentIndex<m.segments.length,'STREAM_ARCHIVE_INDEX');
 need(['original','frozen'].includes(mode)&&Number.isFinite(priceStep)&&priceStep>0&&typeof priceStepSource==='string'&&priceStepSource.length>0&&priceStepSource.length<=200,'STREAM_ARCHIVE_OPTIONS');
 const s=m.segments[segmentIndex],frozen=mode==='frozen';
 const compact=frozen&&s.bars>MAX_PIVOT_BUFFER&&s.bars<=MAX_COMPACT_PIVOT_BARS;
 const identity=JSON.stringify([VERSION,frozen?EVALUATION:STREAM,frozen?FROZEN:ORIGINAL,frozen?jsonHash(PROTOCOL):null,frozen?PIVOTS:null,frozen?MAX_PIVOT_BUFFER:null,m.manifestSha256,m.auditPlanSha256,m.exchange,m.symbol,m.timeframe,segmentIndex,s.startMs,s.endMs,s.sequenceSha256,priceStep,priceStepSource,...(compact?[COMPACT,MAX_COMPACT_PIVOT_BARS]:[])]);
 return {id:hash(identity),identity,segment:s,mode};
}
export function checkedStreamReport(report,m,opts){
 const x=streamArchiveIdentity(m,opts),frozen=x.mode==='frozen';
 const {pages:ignored,...canonical}=report,{reportSha256,...body}=canonical;
 need(canonical.protocol===(frozen?EVALUATION:STREAM)&&canonical.engine===(frozen?FROZEN:ORIGINAL)&&canonical.status===(frozen?'AUDITED_SEGMENT_FROZEN_EVALUATION_VERIFIED':'AUDITED_SEGMENT_STREAM_VERIFIED')&&canonical.manifestSha256===m.manifestSha256&&canonical.auditPlanSha256===m.auditPlanSha256&&canonical.exchange===m.exchange&&canonical.symbol===m.symbol&&canonical.timeframe===m.timeframe&&canonical.segmentIndex===opts.segmentIndex&&JSON.stringify(canonical.segment)===JSON.stringify(x.segment)&&canonical.priceStep===opts.priceStep&&canonical.priceStepSource===opts.priceStepSource&&canonical.noTrading===true&&canonical.noPromotion===true&&canonical.noCrossGapReplay===true&&canonical.noSyntheticBars===true&&canonical.noTrainingExport===true&&hex(reportSha256)&&jsonHash(body)===reportSha256,'STREAM_ARCHIVE_REPORT_SCOPE');
 const keys=frozen?KEYS:CHANNELS;
 need(keys.every(k=>Number.isSafeInteger(canonical.counts?.[k])&&canonical.counts[k]>=0&&hex(canonical.eventSha256?.[k])),'STREAM_ARCHIVE_SIGNAL_SCOPE');
 if(frozen){
  need(canonical.simulationProtocol===PROTOCOL.id&&canonical.warmupBars===PROTOCOL.warmupBars&&canonical.maxHoldingBars===PROTOCOL.maxHoldingBars&&JSON.stringify(canonical.costs)===JSON.stringify(PROTOCOL.costs)&&canonical.noTuning===true&&canonical.noPortfolioAggregation===true&&canonical.independentSegmentCapital===true&&canonical.scope==='FROZEN_RETROSPECTIVE_DESCRIPTIVE_ONLY'&&KEYS.every(k=>Array.isArray(canonical.simulations?.[k])&&canonical.simulations[k].length===PROTOCOL.costs.length&&canonical.simulations[k].every((v,i)=>v.cost===PROTOCOL.costs[i].id)),'STREAM_ARCHIVE_FROZEN_SCOPE');
  const expected=x.segment.bars<=PROTOCOL.warmupBars+30?'INSUFFICIENT_PIVOT_CONTEXT':x.segment.bars>MAX_COMPACT_PIVOT_BARS?'DEFERRED_LARGE_SEGMENT':'ORIGINAL_PIVOT_COUNTS_VERIFIED';
  need(canonical.pivotDiagnostics?.status===expected&&(expected!=='ORIGINAL_PIVOT_COUNTS_VERIFIED'||canonical.pivotDiagnostics.protocol===PIVOTS),'STREAM_ARCHIVE_PIVOT_SCOPE');
  if(x.segment.bars>MAX_PIVOT_BUFFER&&x.segment.bars<=MAX_COMPACT_PIVOT_BARS)need(canonical.pivotDiagnostics.implementation===COMPACT&&CHANNELS.every(ch=>canonical.pivotDiagnostics.channels?.[ch]?.events===canonical.counts[ch+'|original']),'STREAM_ARCHIVE_COMPACT_SCOPE');
 }else need(canonical.scope==='ORIGINAL_SIGNAL_HASHES_ONLY','STREAM_ARCHIVE_ORIGINAL_SCOPE');
 JSON.stringify(canonical,(_k,v)=>{if(typeof v==='number')need(Number.isFinite(v),'STREAM_ARCHIVE_NONFINITE');return v;});
 return encodeVerifiedReport(canonical,x.identity,{maxBytes:MAX_BYTES});
}
export function verifyCachedStreamReport(row,m,opts){
 const x=streamArchiveIdentity(m,opts);
 need(row&&row.identity===x.identity&&hex(row.report_sha)&&hex(row.archive_sha)&&Number.isSafeInteger(Number(row.raw_bytes))&&Number(row.raw_bytes)>0&&Number(row.raw_bytes)<=MAX_BYTES&&Buffer.isBuffer(row.report_gzip)&&row.report_gzip.length<=MAX_BYTES+65536,'STREAM_ARCHIVE_CACHE_SCOPE');
 const raw=gunzipSync(row.report_gzip,{maxOutputLength:MAX_BYTES});
 need(raw.length===Number(row.raw_bytes)&&hash(raw)===row.archive_sha,'STREAM_ARCHIVE_CACHE_SHA');
 const report=JSON.parse(raw.toString('utf8')),encoded=checkedStreamReport(report,m,opts);
 return verifyArchive(row,encoded);
}
const receipt=(status,x,report)=>({status,id:x.id,reportSha256:report.reportSha256,exchange:report.exchange,symbol:report.symbol,timeframe:report.timeframe,bars:report.segment.bars,mode:x.mode,pivotStatus:report.pivotDiagnostics?.status??null,noTrading:true,noTrainingExport:true});
export async function archiveVerifiedStreamManifest(pool,m,opts={}){
 const x=streamArchiveIdentity(m,opts),env=opts.env??process.env;
 const rss=()=>process.memoryUsage().rss;
 if(rss()>=220*1048576)return {status:'STREAM_ARCHIVE_PAUSED_MEMORY',noTrading:true};
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query("SET LOCAL statement_timeout='60s'");
  const lock=await client.query('SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS locked',[x.id]);
  if(lock.rows[0]?.locked!==true){await client.query('ROLLBACK');return {status:'STREAM_ARCHIVE_BUSY',id:x.id,noTrading:true};}
  // Recheck the anomaly registry even when a verified report already exists.
  const holds=()=>heldAnomalies(client,{exchange:m.exchange,symbol:m.symbol,timeframe:m.timeframe,startMs:x.segment.startMs,endMs:x.segment.endMs});
  need((await holds()).length===0,'STREAM_ARCHIVE_NEW_HOLD');
  await initializeSegmentArchive(client);
  const cached=await readSegmentArchive(client,x.id);
  need(cached.rowCount<=1,'STREAM_ARCHIVE_CACHE_COUNT');
  if(cached.rowCount===1){
   const report=verifyCachedStreamReport(cached.rows[0],m,opts);
   need((await holds()).length===0,'STREAM_ARCHIVE_NEW_HOLD');
   await client.query('COMMIT');return receipt('STREAM_REPORT_ALREADY_ARCHIVED_VERIFIED',x,report);
  }
  const size=await client.query('SELECT pg_database_size(current_database())::bigint AS bytes');
  if(storageState(Number(size.rows[0]?.bytes),storageBudget(env)).warning){await client.query('ROLLBACK');return {status:'STREAM_ARCHIVE_PAUSED_STORAGE',noTrading:true};}
  const report=await replayManifestSegment(client,m,opts);
  if(!['AUDITED_SEGMENT_STREAM_VERIFIED','AUDITED_SEGMENT_FROZEN_EVALUATION_VERIFIED'].includes(report.status)){await client.query('ROLLBACK');return report;}
  if(rss()>=240*1048576){await client.query('ROLLBACK');return {status:'STREAM_ARCHIVE_PAUSED_MEMORY',noTrading:true};}
  const encoded=checkedStreamReport(report,m,opts);
  const cap=await client.query('SELECT pg_database_size(current_database())::bigint AS bytes');
  if(storageState(Number(cap.rows[0]?.bytes),storageBudget(env),encoded.gzip.length*3+65536).warning){await client.query('ROLLBACK');return {status:'STREAM_ARCHIVE_PAUSED_STORAGE',noTrading:true};}
  const stored=await insertSegmentArchive(client,encoded),back=await readSegmentArchive(client,x.id);
  need(back.rowCount===1,'STREAM_ARCHIVE_MISSING');
  const verified=verifyCachedStreamReport(back.rows[0],m,opts);
  need(verified.reportSha256===report.reportSha256&&(await holds()).length===0,'STREAM_ARCHIVE_READBACK_CONFLICT');
  await client.query('COMMIT');
  return receipt(stored.rowCount?'STREAM_REPORT_ARCHIVED_VERIFIED':'STREAM_REPORT_ALREADY_ARCHIVED_VERIFIED',x,verified);
 }catch(e){try{await client.query('ROLLBACK');}catch{}throw e;}
 finally{client.release();}
}
export async function archiveAuditedSegmentStream(pool,{exchange,symbol,timeframe,env=process.env,...opts}={}){
 if(env.CJ_HISTORICAL_SEGMENT_STREAM_ARCHIVE_ENABLED!=='1'||env.CJ_HISTORICAL_SEGMENT_STREAM_ENABLED!=='1'||env.CJ_HISTORICAL_SEGMENTED_INPUT_ENABLED!=='1'||(opts.mode==='frozen'&&env.CJ_HISTORICAL_SEGMENT_FROZEN_ENABLED!=='1'))return {status:'STREAM_ARCHIVE_DISABLED',noTrading:true};
 const m=await buildAuditedSegmentManifest(pool,{exchange,symbol,timeframe,env});
 if(m.status!=='AUDITED_SEGMENT_MANIFEST_VERIFIED')return m;
 return archiveVerifiedStreamManifest(pool,m,{...opts,env});
}
