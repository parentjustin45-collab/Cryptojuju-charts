/* Bounded, read-only diagnosis of the three unresolved 1000PEPE windows.
 * No canonical inserts, no retry resets, no substitutions or OHLC relaxation. */
import {createHash} from 'node:crypto';
import {extensionWindows,VERSION as PROTOCOL,LAUNCH} from './older-history-worker.mjs';
import {fetchBitunixDataPilot} from '../bitunix-data-pilot.mjs';
import {makeBitunixFetchPage} from '../../bitunix-adapter.mjs';
import {classifyHistory} from '../../quality-gate.mjs';
import {normalizeBitunixOpenEnvelope} from '../../ohlc-bitunix-open-envelope.mjs';
import {VERIFIED_INTERVALS} from '../research-batch.mjs';
import {storageState} from './storage-policy.mjs';
export const VERSION='CJ_OLDER_PEPE_DIAGNOSTIC_V1';
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(v,m)=>{if(!v)throw Error(m)};
export function describeRead(r){
 const w=r.historyWindow,step=w.intervalMs,anchorStart=w.startTime-r.provenance.anchorBars*step,rows=r.rawRows??[];
 const c=classifyHistory(rows,{startTime:anchorStart,endTime:w.endTime,intervalMs:step});
 const normalized=normalizeBitunixOpenEnvelope(rows,{intervalMs:step});
 const missing=c.missing.map(time=>({time,utc:new Date(time).toISOString(),anchor:time<w.startTime}));
 return {status:r.status,reason:r.reason??null,rawSha256:r.provenance.rawSha256,rawCount:rows.length,quality:r.quality??null,missing,rawInvalid:c.issues,normalizationIssues:normalized.issues,requestErrors:(r.requests??[]).filter(x=>x.error),requests:r.requests??[]};
}
export async function diagnoseWindow(j,{fetchWindow=fetchBitunixDataPilot,fetchPage,now=Date.now}={}){
 const step=VERIFIED_INTERVALS[j.timeframe];
 need(j.symbol==='1000PEPEUSDT'&&['1h','30m','15m'].includes(j.timeframe)&&j.bars===480&&j.startMs-3*step>=LAUNCH[j.symbol],'PEPE_DIAGNOSTIC_SCOPE');
 const options={symbol:j.symbol,timeframe:j.timeframe,closedBars:j.bars,historicalEndExclusiveMs:j.endMs,anchorBars:3,retries:0,fetchPage};
 const a=await fetchWindow({...options,nowMs:now(),pageBars:150}),b=await fetchWindow({...options,nowMs:now(),pageBars:75});
 const first=describeRead(a),alternate=describeRead(b);
 const ma=new Map((a.rawRows??[]).map(x=>[x.time,JSON.stringify(x)])),mb=new Map((b.rawRows??[]).map(x=>[x.time,JSON.stringify(x)]));
 const changed=[...ma].filter(([t,v])=>mb.has(t)&&mb.get(t)!==v).map(([time])=>time);
 const sameMissing=JSON.stringify(first.missing)===JSON.stringify(alternate.missing);
 return {window:j,first,alternate,overlapChangedTimes:changed,identicalMissingTimes:sameMissing,classification:a.status==='DATA_READY_FOR_RESEARCH_ONLY'&&b.status==='DATA_READY_FOR_RESEARCH_ONLY'&&changed.length===0?'BOTH_PAGE_LAYOUTS_READY':first.missing.length&&sameMissing?'SAME_MISSING_TIMESTAMPS_IN_BOTH_LAYOUTS':alternate.status==='DATA_READY_FOR_RESEARCH_ONLY'?'ALTERNATE_PAGE_LAYOUT_READY_REQUIRES_DOUBLE_READ':first.normalizationIssues.length||alternate.normalizationIssues.length?'OHLC_NORMALIZATION_ISSUES_PRESENT':'OTHER_SOURCE_OR_PAGINATION_FAILURE'};
}
export async function runOlderDiagnostic(db,{env=process.env,fetchWindow=fetchBitunixDataPilot,fetchPage=makeBitunixFetchPage({fetchImpl:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(10000)})})}={}){
 if(env.CJ_OLDER_PEPE_DIAGNOSTIC_ENABLED!=='1')return {status:'DIAGNOSTIC_DISABLED'};
 if(process.memoryUsage().rss>280*1048576)return {status:'PAUSED_MEMORY'};
 const cap=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');if(storageState(Number(cap.rows[0]?.bytes)).warning)return {status:'PAUSED_STORAGE'};
 await db.query("CREATE TABLE IF NOT EXISTS cj_older_pepe_diagnostics (id char(64) PRIMARY KEY,report text NOT NULL,report_sha256 char(64) NOT NULL,created_at timestamptz NOT NULL DEFAULT now())");
 const q=await db.query("SELECT trim(id) AS id,symbol,timeframe,start_ms,end_ms,bars,attempts,status,error,lease_until FROM cj_older_history_windows WHERE protocol=$1 AND symbol='1000PEPEUSDT' AND timeframe IN ('1h','30m','15m') AND status IN ('RETRY','BLOCKED') ORDER BY priority",[PROTOCOL]);
 const plan=new Map(extensionWindows().map(j=>[j.id,j]));
 for(const x of q.rows){
  const j=plan.get(x.id);need(j&&j.symbol===x.symbol&&j.timeframe===x.timeframe&&j.startMs===Number(x.start_ms)&&j.endMs===Number(x.end_ms)&&j.bars===x.bars,'PEPE_DIAGNOSTIC_WINDOW_MISMATCH');
  const id=sha(JSON.stringify([VERSION,j.id]));
  const old=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_older_pepe_diagnostics WHERE id=$1',[id]);
  if(old.rowCount){need(sha(old.rows[0].report)===old.rows[0].sha,'PEPE_DIAGNOSTIC_READBACK');continue;}
  const r=await diagnoseWindow(j,{fetchWindow,fetchPage});
  const report={version:VERSION,id,queueStatus:x.status,attempts:x.attempts,leaseUntil:x.lease_until,...r,noCanonicalWrites:true,noRetryReset:true,noTrading:true};
  const body=JSON.stringify(report),digest=sha(body);need(Buffer.byteLength(body)<1000000,'PEPE_DIAGNOSTIC_SIZE');
  await db.query('INSERT INTO cj_older_pepe_diagnostics(id,report,report_sha256) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[id,body,digest]);
  const saved=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_older_pepe_diagnostics WHERE id=$1',[id]);need(saved.rowCount===1&&sha(saved.rows[0].report)===saved.rows[0].sha,'PEPE_DIAGNOSTIC_READBACK');
  const d=JSON.parse(saved.rows[0].report);
  const compact=v=>({status:v.status,reason:v.reason,quality:v.quality,missing:v.missing.slice(0,12),missingCount:v.missing.length,rawInvalid:v.rawInvalid.slice(0,6),normalizationIssues:v.normalizationIssues.slice(0,6),requestErrors:v.requestErrors.slice(0,6)});
  return {status:'PEPE_DIAGNOSTIC_VERIFIED',reportSha256:saved.rows[0].sha,window:d.window,attempts:d.attempts,leaseUntil:d.leaseUntil,classification:d.classification,first:compact(d.first),alternate:compact(d.alternate),overlapChangedTimes:d.overlapChangedTimes.slice(0,12),identicalMissingTimes:d.identicalMissingTimes,noCanonicalWrites:true};
 }
 return {status:'PEPE_DIAGNOSTICS_COMPLETE',unresolvedWindows:q.rowCount,noCanonicalWrites:true};
}
