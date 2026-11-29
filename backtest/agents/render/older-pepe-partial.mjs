/* Partial recovery is isolated from canonical and backtest tables. Two
 * independent page layouts, exact matching raw rows, existing envelope policy,
 * explicit holes, and a permanent hold ledger; no retries on a recorded case. */
import {createHash} from 'node:crypto';
import {extensionWindows,VERSION as PROTOCOL} from './older-history-worker.mjs';
import {VERSION as DIAGNOSTIC} from './older-history-diagnostic.mjs';
import {GAPS} from './older-pepe-gap-probe.mjs';
import {fetchBitunixDataPilot} from '../bitunix-data-pilot.mjs';
import {makeBitunixFetchPage} from '../../bitunix-adapter.mjs';
import {normalizeBitunixOpenEnvelope} from '../../ohlc-bitunix-open-envelope.mjs';
import {VERIFIED_INTERVALS} from '../research-batch.mjs';
import {initializeAnomalyRegistry,recordAnomaly,heldAnomalies,splitContiguous} from './historical-anomaly-registry.mjs';
import {storageState} from './storage-policy.mjs';
export const VERSION='CJ_OLDER_PEPE_PARTIAL_V1';
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(v,m)=>{if(!v)throw Error(m)};
const fields=['open','high','low','close','volume'];
const HUMAN={
 '30m':{timezone:'Reykjavik UTC+0',date:'2024-05-19',gap:'02:30',before:{time:'02:00',ohlc:[0.0095184,0.0095493,0.0094501,0.0095211],volumeDisplay:'886.69M',imageSha256:'5e79249ab8f4e3a0772316247a4369c055285ed4dcc238d40f920b11c4e3e231'},after:{time:'03:00',ohlc:[0.0095211,0.0095718,0.0094789,0.0094889],volumeDisplay:'164.73M',imageSha256:'e0f56096350c6cea8afb548f28a09331b47cb3babe2374a802b96c4a87f92444'},userReportedGap:true},
 '15m':{timezone:'Reykjavik UTC+0',date:'2024-05-30',gap:'16:15',before:{time:'16:00',ohlc:[0.0143390,0.0144143,0.0142544,0.0142601],volumeDisplay:'817.83M',imageSha256:'fe7558eb1b63c3c954097ce40070ece5f13c8a618f115448838b2823414b4591'},after:{time:'16:30',ohlc:[0.0142601,0.0144987,0.0143721,0.0143721],volumeDisplay:'102.08M',imageSha256:'ccc1dfb9cb6aef3922d6b0359f62fcac30ba7d5485e25198483ff54c9e318b6a'},userReportedGap:true}
};
function index(rows){
 const map=new Map(),duplicates=new Set();
 for(const r of rows){if(map.has(r.time))duplicates.add(r.time);else map.set(r.time,r);}
 return {map,duplicates};
}
const rawValid=r=>r&&fields.every(k=>r[k]!==null&&r[k]!==undefined&&String(r[k]).trim()!==''&&Number.isFinite(Number(r[k])))&&fields.slice(0,4).every(k=>Number(r[k])>0)&&Number(r.volume)>=0&&Number(r.high)>=Number(r.low);
export function stagePartial(j,first,second,held=[]){
 const step=VERIFIED_INTERVALS[j.timeframe],a=index(first),b=index(second),holds=new Set(held.map(x=>x.time)),stable=[],excluded=[];
 for(let t=j.startMs;t<j.endMs;t+=step){
  const x=a.map.get(t),y=b.map.get(t);
  const reason=holds.has(t)?'REGISTERED_HOLD':a.duplicates.has(t)||b.duplicates.has(t)?'DUPLICATE_SOURCE':!x||!y?'MISSING_IN_ONE_OR_BOTH_READS':JSON.stringify(x)!==JSON.stringify(y)?'CONFLICTING_READS':!rawValid(x)?'INVALID_RAW_FIELDS':null;
  if(reason)excluded.push({time:t,reason});else stable.push(x);
 }
 const accepted=[],corrections=[];
 // Normalize only inside actual continuous runs, never using a predecessor across a gap.
 for(const segment of splitContiguous(stable,step)){
  const r=normalizeBitunixOpenEnvelope(segment,{intervalMs:step}),bad=new Set(r.issues.map(x=>x.time));
  for(const c of r.candles){
   if(bad.has(c.time)||c.high<Math.max(c.open,c.close)||c.low>Math.min(c.open,c.close))excluded.push({time:c.time,reason:'UNCONFIRMED_OHLC'});
   else accepted.push(c);
  }
  corrections.push(...r.changes.filter(x=>!bad.has(x.time)));
 }
 excluded.sort((x,y)=>x.time-y.time);
 const segments=splitContiguous(accepted,step).map(r=>({startMs:r[0].time,endMs:r.at(-1).time+step,bars:r.length,sha256:sha(JSON.stringify(r))}));
 need(accepted.length+excluded.length===j.bars,'PARTIAL_ACCOUNTING');
 return {accepted,excluded,corrections,segments,acceptedSha256:sha(JSON.stringify(accepted)),noCanonicalWrites:true,noBacktestEligibility:true,noSyntheticBars:true};
}
async function evidence(db,j){
 const id=sha(JSON.stringify([DIAGNOSTIC,j.id]));
 const q=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_older_pepe_diagnostics WHERE id=$1',[id]);
 need(q.rowCount===1&&sha(q.rows[0].report)===q.rows[0].sha,'PARTIAL_DIAGNOSTIC_SHA');
 const r=JSON.parse(q.rows[0].report),t=GAPS[j.timeframe];
 need(r.window.id===j.id&&r.first.missing.some(x=>x.time===t&&!x.anchor)&&r.alternate.missing.some(x=>x.time===t&&!x.anchor),'PARTIAL_DIAGNOSTIC_SCOPE');
 return q.rows[0].sha;
}
export async function runPepePartial(db,{env=process.env,fetchWindow=fetchBitunixDataPilot,fetchPage=makeBitunixFetchPage({fetchImpl:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(5000),cache:'no-store',credentials:'omit'})})}={}){
 if(env.CJ_OLDER_PEPE_PARTIAL_ENABLED!=='1')return {status:'PARTIAL_DISABLED'};
 if(process.memoryUsage().rss>280*1048576)return {status:'PAUSED_MEMORY'};
 const cap=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');if(storageState(Number(cap.rows[0]?.bytes)).warning)return {status:'PAUSED_STORAGE'};
 await initializeAnomalyRegistry(db);
 await db.query("CREATE TABLE IF NOT EXISTS cj_older_pepe_partial (id char(64) PRIMARY KEY,window_id char(64) UNIQUE NOT NULL,status text NOT NULL,report text,report_sha256 char(64),created_at timestamptz NOT NULL DEFAULT now())");
 const q=await db.query("SELECT trim(id) AS id,symbol,timeframe,start_ms,end_ms,bars FROM cj_older_history_windows WHERE protocol=$1 AND symbol='1000PEPEUSDT' AND timeframe IN ('30m','15m') AND status='BLOCKED' ORDER BY priority",[PROTOCOL]);
 const plan=new Map(extensionWindows().map(j=>[j.id,j]));
 for(const x of q.rows){
  const j=plan.get(x.id),t=GAPS[x.timeframe],step=VERIFIED_INTERVALS[x.timeframe];
  need(j&&j.symbol===x.symbol&&j.timeframe===x.timeframe&&j.startMs===Number(x.start_ms)&&j.endMs===Number(x.end_ms)&&j.bars===Number(x.bars)&&t>=j.startMs&&t+step<j.endMs,'PARTIAL_SCOPE');
  const diagnosticSha256=await evidence(db,j),scope={exchange:'BITUNIX',symbol:j.symbol,timeframe:j.timeframe,startMs:j.startMs,endMs:j.endMs};
  const eventScope=time=>({exchange:scope.exchange,symbol:scope.symbol,timeframe:scope.timeframe,time});
  const id=sha(JSON.stringify([VERSION,j.id]));
  const claim=await db.query("INSERT INTO cj_older_pepe_partial(id,window_id,status) VALUES($1,$2,'PROBING') ON CONFLICT DO NOTHING RETURNING id",[id,j.id]);if(!claim.rowCount)continue;
  await recordAnomaly(db,eventScope(t),{classification:'SOURCE_GAP_CONFIRMED_BY_TWO_REST_LAYOUTS_AND_USER_GRAPH',diagnosticSha256,human:HUMAN[j.timeframe],imageEvidence:'SHA256 and transcription only; original images retained in conversation',sourceCorrectionRequired:true});
  await recordAnomaly(db,eventScope(t+step),{classification:'NEIGHBOR_SOURCE_CONFLICT_REVIEW_HOLD',diagnosticSha256,human:HUMAN[j.timeframe].after,reason:'previous gap probe observed changing raw values by page layout; 15m human graph shows invalid low',sourceCorrectionRequired:true});
  const holds=await heldAnomalies(db,scope);
  const opts={symbol:j.symbol,timeframe:j.timeframe,closedBars:j.bars,historicalEndExclusiveMs:j.endMs,anchorBars:3,retries:0,fetchPage};
  const a=await fetchWindow({...opts,pageBars:150}),b=await fetchWindow({...opts,pageBars:75});
  need([a,b].every(r=>r.market?.symbol===j.symbol&&r.market?.timeframe===j.timeframe&&r.historyWindow?.startTime===j.startMs&&r.historyWindow?.endTime===j.endMs&&Array.isArray(r.rawRows)&&sha(JSON.stringify(r.rawRows))===r.provenance?.rawSha256),'PARTIAL_RAW_PROOF');
  const transport=[a,b].some(r=>(r.requests??[]).some(x=>x.error&&!/^Bitunix incomplete page:/.test(x.error)));
  need(!transport,'PARTIAL_TRANSPORT_FAILURE');
  const result=stagePartial(j,a.rawRows,b.rawRows,holds);
  for(const e of result.excluded)if(e.reason!=='REGISTERED_HOLD')await recordAnomaly(db,eventScope(e.time),{classification:e.reason,windowId:j.id,diagnosticSha256,rawReadSha256:[a.provenance.rawSha256,b.provenance.rawSha256],partialReportId:id,requiresManualReview:true});
  const report={version:VERSION,id,window:j,diagnosticSha256,holds,rawReads:[a.rawRows,b.rawRows],rawSha256:[a.provenance.rawSha256,b.provenance.rawSha256],requests:[a.requests,b.requests],...result},body=JSON.stringify(report),digest=sha(body);
  need(Buffer.byteLength(body)<2000000,'PARTIAL_REPORT_SIZE');
  const save=await db.query("UPDATE cj_older_pepe_partial SET status='VERIFIED_STAGED',report=$2,report_sha256=$3 WHERE id=$1 AND status='PROBING'",[id,body,digest]);need(save.rowCount===1,'PARTIAL_SAVE');
  const back=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_older_pepe_partial WHERE id=$1',[id]);need(back.rowCount===1&&back.rows[0].sha===digest&&sha(back.rows[0].report)===digest,'PARTIAL_READBACK');
  const saved=JSON.parse(back.rows[0].report),replay=stagePartial(j,...saved.rawReads,saved.holds);
  need(replay.acceptedSha256===saved.acceptedSha256&&JSON.stringify(replay.excluded)===JSON.stringify(saved.excluded)&&JSON.stringify(replay.segments)===JSON.stringify(saved.segments),'PARTIAL_REPLAY');
  return {status:'PEPE_PARTIAL_VERIFIED_STAGED',reportSha256:digest,timeframe:j.timeframe,bars:j.bars,accepted:result.accepted.length,excluded:result.excluded,segments:result.segments,corrections:result.corrections.length,registeredHolds:holds.length,noCanonicalWrites:true,noBacktestEligibility:true};
 }
 return {status:'PEPE_PARTIAL_NO_NEW_WORK',noCanonicalWrites:true};
}
