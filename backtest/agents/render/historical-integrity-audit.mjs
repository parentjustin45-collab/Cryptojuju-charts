/* Bounded independent audit of the frozen Binance inventory and original
 * Bitunix cohort (core + listing-adjusted older). No market-data mutations,
 * no network, no LLM, no promotion. Expansion is explicitly outside this
 * frozen scope until its collection completes. */
import {createHash} from 'node:crypto';
import {planArchives,PROTOCOL as BINANCE_PROTOCOL,TARGET} from './binance-library.mjs';
import {replayCanonicalBinanceReceipt} from './binance-composite-integration.mjs';
import {FIVE_CASES} from './five-by-five.mjs';
import {historicalTargetFor} from './historical-period.mjs';
import {extensionWindows,VERSION as OLDER_PROTOCOL} from './older-history-worker.mjs';
import {heldAnomalies} from './historical-anomaly-registry.mjs';
import {replayApproved} from './older-pepe-integrate.mjs';
import {VERIFIED_INTERVALS} from '../research-batch.mjs';
import {storageState} from './storage-policy.mjs';
export const VERSION='CJ_HISTORICAL_INTEGRITY_AUDIT_V1';
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(x,m)=>{if(!x)throw Error(m)};
const fields=['open_price','high_price','low_price','close_price','volume'];
export function auditPlan(){
 const out=[];
 for(const j of planArchives())out.push({kind:'BINANCE',key:j.key,bars:j.bars,job:j});
 for(const {symbol,timeframe} of FIVE_CASES){
  const {startMs,endMs}=historicalTargetFor(symbol,timeframe),step=VERIFIED_INTERVALS[timeframe];
  for(let t=startMs;t<endMs;t+=3000*step){
   const end=Math.min(endMs,t+3000*step);
   out.push({kind:'BITUNIX_CORE',key:[symbol,timeframe,t].join('|'),bars:(end-t)/step,job:{symbol,timeframe,startMs:t,endMs:end}});
  }
 }
 for(const j of extensionWindows())out.push({kind:'BITUNIX_OLDER',key:j.id,bars:j.bars,job:j});
 return out.map((u,priority)=>({...u,priority,id:sha(JSON.stringify([VERSION,u.kind,u.key]))}));
}
export function verifyAuditRows(rows,{symbol,timeframe,startMs,endMs,exchange='BITUNIX'},expected=null,holds=[]){
 const step=VERIFIED_INTERVALS[timeframe],held=new Set(holds.map(x=>x.time)),seq=createHash('sha256');
 let i=0;
 need(step&&Number.isSafeInteger(startMs)&&Number.isSafeInteger(endMs)&&startMs%step===0&&endMs%step===0&&endMs>startMs&&held.size===holds.length&&holds.every(h=>h.time>=startMs&&h.time<endMs&&h.time%step===0),'AUDIT_RANGE');
 for(let t=startMs;t<endMs;t+=step){
  if(held.has(t))continue;
  const r=rows[i],v=fields.map(k=>Number(r?.[k]));
  need(r&&Number(r.open_ms)===t&&v.every(Number.isFinite)&&v[0]>0&&v[2]>0&&v[3]>0&&v[4]>=0&&v[1]>=Math.max(v[0],v[3])&&v[2]<=Math.min(v[0],v[3]),'AUDIT_ROW_OR_GAP');
  const digest=sha(JSON.stringify([...(exchange==='BINANCE_UM'?[exchange]:[]),symbol,timeframe,t,...v]));
  need(r.fingerprint===digest&&(!expected||(expected[i]?.open_ms===t&&expected[i]?.candle_sha256===digest)),'AUDIT_CANDLE_SHA');
  seq.update(digest+'\n');i++;
 }
 need(i===rows.length&&(!expected||i===expected.length),'AUDIT_ROW_COUNT');
 return {verifiedBars:i,excludedBars:held.size,sequenceSha256:seq.digest('hex')};
}
async function auditBinance(db,u){
 const j=u.job,q=await db.query("SELECT q.status,q.protocol,q.symbol,q.timeframe,q.start_ms,q.end_ms,q.bars AS target_bars,trim(r.zip_sha256) AS digest,trim(r.sequence_sha256) AS seq,r.zip_bytes,r.bars,r.receipt_kind FROM cj_binance_um_archive_queue q JOIN cj_binance_um_receipts r USING(archive_key) WHERE q.archive_key=$1",[j.key]);
 const r=q.rows[0];need(q.rowCount===1&&r.status==='VERIFIED'&&r.protocol===BINANCE_PROTOCOL&&r.symbol===j.symbol&&r.timeframe===j.timeframe&&Number(r.start_ms)===j.startMs&&Number(r.end_ms)===j.endMs&&Number(r.target_bars)===j.bars,'AUDIT_BINANCE_QUEUE');
 const p=await replayCanonicalBinanceReceipt(db,j,r);
 const c=await db.query("SELECT open_ms,open_price,high_price,low_price,close_price,volume,trim(candle_sha256) AS fingerprint,archive_key FROM cj_binance_um_candles WHERE symbol=$1 AND timeframe=$2 AND open_ms>=$3 AND open_ms<$4 ORDER BY open_ms",[j.symbol,j.timeframe,j.startMs,j.endMs]);
 need(c.rows.every(x=>x.archive_key===j.key),'AUDIT_BINANCE_ARCHIVE_OWNER');
 const v=verifyAuditRows(c.rows,{...j,exchange:'BINANCE_UM'},p.rows);
 need(v.sequenceSha256===r.seq,'AUDIT_BINANCE_SEQUENCE');
 return {...v,receiptKind:r.receipt_kind,sourceReplay:true};
}
async function auditBitunix(db,u){
 const j=u.job,holds=await heldAnomalies(db,{exchange:'BITUNIX',...j});
 const c=await db.query("SELECT c.open_ms,c.open_price,c.high_price,c.low_price,c.close_price,c.volume,trim(c.candle_sha256) AS fingerprint,trim(c.original_source_sha256) AS source_sha,EXISTS(SELECT 1 FROM cj_historical_source_receipts r WHERE r.symbol=c.symbol AND r.timeframe=c.timeframe AND r.raw_sha256=c.original_source_sha256 AND r.start_ms<=c.open_ms AND r.end_ms>c.open_ms AND r.status IN ('VERIFIED_TWO_READS','VERIFIED_PARTIAL_TWO_LAYOUTS')) AS has_receipt FROM cj_historical_candles c WHERE c.symbol=$1 AND c.timeframe=$2 AND c.open_ms>=$3 AND c.open_ms<$4 ORDER BY c.open_ms",[j.symbol,j.timeframe,j.startMs,j.endMs]);
 need(c.rows.every(x=>x.has_receipt===true&&/^[a-f0-9]{64}$/.test(x.source_sha)),'AUDIT_BITUNIX_SOURCE_RECEIPT');
 let expected=null,partialReplay=false;
 if(u.kind==='BITUNIX_OLDER'){
  const q=await db.query("SELECT status,protocol,trim(source_sha256) AS sha,symbol,timeframe,start_ms,end_ms,bars FROM cj_older_history_windows WHERE id=$1",[j.id]);
  const r=q.rows[0];need(q.rowCount===1&&r.protocol===OLDER_PROTOCOL&&r.symbol===j.symbol&&r.timeframe===j.timeframe&&Number(r.start_ms)===j.startMs&&Number(r.end_ms)===j.endMs&&Number(r.bars)===j.bars,'AUDIT_OLDER_QUEUE');
  if(holds.length){
   need(r.status==='BLOCKED'&&holds.length===2&&j.symbol==='1000PEPEUSDT','AUDIT_OLDER_HOLD_SCOPE');
   const a=await db.query("SELECT p.report,trim(p.report_sha256) AS sha,i.report AS integration,trim(i.report_sha256) AS integration_sha FROM cj_older_pepe_partial p JOIN cj_older_pepe_integrations i ON i.partial_id=p.id WHERE p.window_id=$1 AND p.status='VERIFIED_STAGED'",[j.id]);
   need(a.rowCount===1&&sha(a.rows[0].integration)===a.rows[0].integration_sha,'AUDIT_PARTIAL_INTEGRATION_SHA');
   const p=replayApproved(a.rows[0].report,a.rows[0].sha,j,holds),i=JSON.parse(a.rows[0].integration);
   need(i.windowId===j.id&&i.partialSha256===a.rows[0].sha&&i.acceptedSha256===p.p.acceptedSha256&&i.segmentReadersVerified===true&&i.fullWindowReplayBlockedByRegistry===true,'AUDIT_PARTIAL_INTEGRATION_SCOPE');
   expected=p.rows;partialReplay=true;
  }else{
   need(r.status==='VERIFIED'&&/^[a-f0-9]{64}$/.test(r.sha),'AUDIT_OLDER_NOT_VERIFIED');
   const a=await db.query("SELECT trim(raw_sha256) AS sha,checked_bars FROM cj_historical_source_receipts WHERE source_key=$1 AND status='VERIFIED_TWO_READS' AND symbol=$2 AND timeframe=$3 AND start_ms=$4 AND end_ms=$5",['older-bitunix|'+j.symbol+'|'+j.timeframe+'|'+j.startMs,j.symbol,j.timeframe,j.startMs,j.endMs]);
   need(a.rowCount===1&&a.rows[0].sha===r.sha&&Number(a.rows[0].checked_bars)===j.bars,'AUDIT_OLDER_RECEIPT');
  }
 }else need(holds.length===0,'AUDIT_UNEXPECTED_CORE_HOLD');
 for(const h of holds){
  const e=await db.query("SELECT body,trim(body_sha256) AS sha FROM cj_historical_anomaly_evidence WHERE anomaly_id=$1",[h.id]);
  need(e.rowCount>0&&e.rows.every(x=>{if(sha(x.body)!==x.sha)return false;const a=JSON.parse(x.body);return a.scope.exchange==='BITUNIX'&&a.scope.symbol===j.symbol&&a.scope.timeframe===j.timeframe&&a.scope.time===h.time&&a.policy.automaticRetry===false&&a.policy.backtestAcrossGap===false;}),'AUDIT_ANOMALY_EVIDENCE');
 }
 return {...verifyAuditRows(c.rows,j,expected,holds),sourceReceiptCoverage:true,partialReplay,rawArchiveReplay:partialReplay};
}
export async function runHistoricalIntegrityAudit(db,{env=process.env,limit=20,budgetMs=15000}={}){
 if(env.CJ_HISTORICAL_INTEGRITY_AUDIT_ENABLED!=='1')return {status:'AUDIT_DISABLED'};
 need(Number.isInteger(limit)&&limit>=1&&limit<=40&&Number.isInteger(budgetMs)&&budgetMs>=1000&&budgetMs<=20000,'AUDIT_BATCH_LIMIT');
 if(process.memoryUsage().rss>280*1048576)return {status:'PAUSED_MEMORY'};
 const cap=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');if(storageState(Number(cap.rows[0]?.bytes)).warning)return {status:'PAUSED_STORAGE'};
 const plan=auditPlan(),planHash=sha(JSON.stringify(plan)),byId=new Map(plan.map(u=>[u.id,u]));
 need(plan.filter(u=>u.kind==='BINANCE').reduce((s,u)=>s+u.bars,0)===TARGET&&plan.filter(u=>u.kind==='BITUNIX_OLDER').reduce((s,u)=>s+u.bars,0)===123517&&plan.filter(u=>u.kind==='BITUNIX_CORE').reduce((s,u)=>s+u.bars,0)===617151,'AUDIT_PLAN_TOTAL');
 await db.query("CREATE TABLE IF NOT EXISTS cj_historical_integrity_audit (id char(64) PRIMARY KEY,protocol text NOT NULL,plan_sha256 char(64) NOT NULL,kind text NOT NULL,unit_key text NOT NULL,priority integer NOT NULL,target_bars integer NOT NULL,status text NOT NULL DEFAULT 'PENDING',report text,report_sha256 char(64),updated_at timestamptz NOT NULL DEFAULT now())");
 await db.query("INSERT INTO cj_historical_integrity_audit(id,protocol,plan_sha256,kind,unit_key,priority,target_bars) SELECT id,$2,$3,kind,key,priority,bars FROM jsonb_to_recordset($1::jsonb) AS u(id text,kind text,key text,priority int,bars int) ON CONFLICT(id) DO NOTHING",[JSON.stringify(plan.map(({id,kind,key,priority,bars})=>({id,kind,key,priority,bars}))),VERSION,planHash]);
 const start=Date.now(),results=[];
 const pending=await db.query("SELECT trim(id) AS id,trim(plan_sha256) AS plan_sha,kind,unit_key,target_bars FROM cj_historical_integrity_audit WHERE protocol=$1 AND status='PENDING' ORDER BY priority LIMIT $2",[VERSION,limit]);
 for(const row of pending.rows){
  if(results.length&&Date.now()-start>=budgetMs)break;
  const u=byId.get(row.id);need(u&&row.plan_sha===planHash&&u.kind===row.kind&&u.key===row.unit_key&&u.bars===Number(row.target_bars),'AUDIT_PLAN_CONFLICT');
  let report;
  try{const v=await (u.kind==='BINANCE'?auditBinance(db,u):auditBitunix(db,u));report={version:VERSION,planHash,id:u.id,kind:u.kind,key:u.key,targetBars:u.bars,status:'VERIFIED',...v};}
  catch(e){report={version:VERSION,planHash,id:u.id,kind:u.kind,key:u.key,targetBars:u.bars,status:'REVIEW_REQUIRED',reason:/^[A-Z0-9_]+$/.test(e.message)?e.message:'AUDIT_QUERY_OR_REPLAY_ERROR'};}
  const body=JSON.stringify(report),digest=sha(body);
  await db.query("UPDATE cj_historical_integrity_audit SET status=$2,report=$3,report_sha256=$4,updated_at=now() WHERE id=$1 AND status='PENDING'",[u.id,report.status,body,digest]);
  const back=await db.query("SELECT report,trim(report_sha256) AS sha FROM cj_historical_integrity_audit WHERE id=$1",[u.id]);need(back.rowCount===1&&back.rows[0].sha===digest&&sha(back.rows[0].report)===digest,'AUDIT_REPORT_READBACK');
  results.push({...report,reportSha256:digest});
 }
 const stats=await db.query("SELECT kind,status,count(*)::int AS units,sum(target_bars)::int AS target_bars,coalesce(sum((report::jsonb->>'verifiedBars')::int),0)::int AS verified_bars,coalesce(sum((report::jsonb->>'excludedBars')::int),0)::int AS excluded_bars FROM cj_historical_integrity_audit WHERE protocol=$1 AND plan_sha256=$2 GROUP BY kind,status ORDER BY kind,status",[VERSION,planHash]);
 const total=stats.rows.reduce((n,r)=>n+Number(r.units),0);need(total===plan.length,'AUDIT_PLAN_COUNT');
 const pendingCount=stats.rows.filter(x=>x.status==='PENDING').reduce((n,x)=>n+Number(x.units),0),review=stats.rows.filter(x=>x.status==='REVIEW_REQUIRED').reduce((n,x)=>n+Number(x.units),0);
 return {status:pendingCount?'AUDIT_IN_PROGRESS':review?'AUDIT_REVIEW_REQUIRED':'AUDIT_FROZEN_SCOPE_VERIFIED',planHash,totalUnits:plan.length,attempted:results.length,pending:pendingCount,review,counts:stats.rows,results,scope:'BINANCE_FROZEN_AND_BITUNIX_ORIGINAL_COHORT_ONLY',bitunixRawFullReplay:false,noMarketDataWrites:true,noTrading:true};
}
