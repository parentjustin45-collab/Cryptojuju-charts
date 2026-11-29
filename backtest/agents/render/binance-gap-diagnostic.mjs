/* Read-only official archive gap diagnostic; never changes original queue/receipts. */
import {createHash} from 'node:crypto';
import {planArchives,downloadArchiveBytes,extractCsv,PROTOCOL} from './binance-library.mjs';
import {VERIFIED_INTERVALS} from '../research-batch.mjs';
import {storageState} from './storage-policy.mjs';
const VERSION='CJ_BINANCE_SOL_GAP_DIAGNOSTIC_V1',sha=x=>createHash('sha256').update(x).digest('hex'),need=(v,m)=>{if(!v)throw Error(m)};
const iso=t=>new Date(t).toISOString(),DAY=86400000;
export function inspectCsv(j,csv){
 const step=VERIFIED_INTERVALS[j.timeframe],times=new Set(),issues=[];let total=0,first=null,last=null,prior=null;
 need(step&&j.endMs-j.startMs===j.bars*step&&j.bars<=3000,'DIAG_TARGET_SCOPE');
 for(const [i,line] of csv.trimEnd().split(/\r?\n/).entries()){
  const a=line.split(',');if(i===0&&['open_time','Open time','openTime'].includes(a[0]))continue;
  const t=Number(a[0]),[o,h,l,c,v]=a.slice(1,6).map(Number),close=Number(a[6]);total++;
  if(a.length!==12||!a.slice(0,7).every(x=>x.trim()!=='')||!Number.isSafeInteger(t)||t%step||t<j.archiveStart||t>=j.archiveEnd||close!==t+step-1||![o,h,l,c,v].every(Number.isFinite)||Math.min(o,l,c)<=0||h<Math.max(o,c)||l>Math.min(o,c)||v<0||times.has(t)||prior!==null&&t<=prior){issues.push({line:i+1,time:Number.isSafeInteger(t)?t:null});continue;}
  times.add(t);first??=t;last=t;prior=t;
 }
 const missing=[];for(let t=j.startMs;t<j.endMs;t+=step)if(!times.has(t))missing.push(t);
 const missingDays=[...new Set(missing.map(t=>iso(t).slice(0,10)))];
 return {expected:j.bars,validTarget:j.bars-missing.length,total,first,last,missing,missingDays,issues:issues.slice(0,20),issueCount:issues.length};
}
function csvOf(j,data){return extractCsv(data.zip,j.key.split('/').at(-1).replace(/\.zip$/,'.csv'));}
export async function diagnoseArchive(j,{fetchImpl=fetch,download=downloadArchiveBytes}={}){
 need(j.symbol==='SOLUSDT'&&/2022-(02|04)\.zip$/.test(j.key)&&['1d','4h','1h','30m','15m'].includes(j.timeframe),'DIAG_SOL_SCOPE');
 const monthly=await download(j,fetchImpl),m=inspectCsv(j,csvOf(j,monthly)),daily=[];
 // At most two official daily files per monthly archive. No repair/merge in this diagnostic.
 for(const date of m.missingDays.slice(0,2)){
  const start=Date.parse(date+'T00:00:00Z'),step=VERIFIED_INTERVALS[j.timeframe],startMs=Math.max(start,j.startMs),endMs=Math.min(start+DAY,j.endMs);
  const key='data/futures/um/daily/klines/'+j.symbol+'/'+j.timeframe+'/'+j.symbol+'-'+j.timeframe+'-'+date+'.zip';
  const d={key,symbol:j.symbol,timeframe:j.timeframe,startMs,endMs,bars:(endMs-startMs)/step,archiveStart:start,archiveEnd:start+DAY,expectedSha:null};
  try{const b=await download(d,fetchImpl),p=inspectCsv(d,csvOf(d,b));const wanted=m.missing.filter(t=>t>=startMs&&t<endMs),absent=new Set(p.missing);
   daily.push({date,key,sha256:b.digest,expected:p.expected,validTarget:p.validTarget,issueCount:p.issueCount,missing:p.missing,foundMissingMonthly:wanted.filter(t=>!absent.has(t)),notFound:wanted.filter(t=>absent.has(t))});
  }catch(e){daily.push({date,key,error:String(e.message).slice(0,160)});}
 }
 const recovered=daily.reduce((n,d)=>n+(d.issueCount===0?(d.foundMissingMonthly?.length??0):0),0);
 return {window:j,monthlySha256:monthly.digest,monthly:m,daily,coveredByDaily:recovered,classification:m.issueCount?'MONTHLY_INVALID_ROWS':m.missing.length===0?'MONTHLY_NOW_COMPLETE':recovered===m.missing.length?'DAILY_COVERS_ALL_GAPS_REQUIRES_MERGE_PROOF':recovered?'DAILY_PARTIAL_COVERAGE':'NO_DAILY_COVERAGE_CONFIRMED',noCanonicalWrites:true,noRetryReset:true,noTrading:true};
}
export async function runBinanceGapDiagnostic(db,{env=process.env,fetchImpl=fetch}={}){
 if(env.CJ_BINANCE_GAP_DIAGNOSTIC_ENABLED!=='1')return {status:'BINANCE_GAP_DIAGNOSTIC_DISABLED'};
 if(process.memoryUsage().rss>280*1048576)return {status:'PAUSED_MEMORY'};
 const cap=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');if(storageState(Number(cap.rows[0]?.bytes)).warning)return {status:'PAUSED_STORAGE'};
 await db.query("CREATE TABLE IF NOT EXISTS cj_binance_gap_diagnostics (id char(64) PRIMARY KEY,status text NOT NULL,report text,report_sha256 char(64),created_at timestamptz NOT NULL DEFAULT now())");
 const q=await db.query("SELECT archive_key,symbol,timeframe,start_ms,end_ms,bars,attempts,status,error FROM cj_binance_um_archive_queue WHERE protocol=$1 AND symbol='SOLUSDT' AND status IN ('RETRY','BLOCKED') AND error='ARCHIVE_TARGET_GAP' ORDER BY priority",[PROTOCOL]);
 const plan=new Map(planArchives().map(j=>[j.key,j]));
 for(const x of q.rows){
  const j=plan.get(x.archive_key);need(j&&j.symbol===x.symbol&&j.timeframe===x.timeframe&&j.startMs===Number(x.start_ms)&&j.endMs===Number(x.end_ms)&&j.bars===Number(x.bars),'DIAG_SOL_QUEUE_SCOPE');
  if(!/2022-(02|04)\.zip$/.test(j.key))continue;
  const id=sha(JSON.stringify([VERSION,j.key]));
  const claim=await db.query("INSERT INTO cj_binance_gap_diagnostics(id,status) VALUES($1,'PROBING') ON CONFLICT DO NOTHING RETURNING id",[id]);if(!claim.rowCount)continue;
  let result;try{result=await diagnoseArchive(j,{fetchImpl});}catch(e){result={window:j,classification:'DIAGNOSTIC_SOURCE_UNAVAILABLE',error:String(e.message).slice(0,160),noCanonicalWrites:true,noRetryReset:true};}
  const report={version:VERSION,id,queueStatus:x.status,attempts:x.attempts,...result},body=JSON.stringify(report),digest=sha(body);need(Buffer.byteLength(body)<500000,'DIAG_REPORT_SIZE');
  const saved=await db.query("UPDATE cj_binance_gap_diagnostics SET status='COMPLETE',report=$2,report_sha256=$3 WHERE id=$1 AND status='PROBING'",[id,body,digest]);need(saved.rowCount===1,'DIAG_SAVE');
  const back=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_binance_gap_diagnostics WHERE id=$1',[id]);need(back.rowCount===1&&back.rows[0].sha===digest&&sha(back.rows[0].report)===digest,'DIAG_READBACK');
  return {status:'BINANCE_GAP_DIAGNOSTIC_VERIFIED',reportSha256:digest,key:j.key,timeframe:j.timeframe,classification:result.classification,error:result.error,expected:j.bars,missingCount:result.monthly?.missing.length,missingDays:result.monthly?.missingDays,first:result.monthly?.first,last:result.monthly?.last,missingFirst:result.monthly?.missing.slice(0,5),missingLast:result.monthly?.missing.slice(-5),coveredByDaily:result.coveredByDaily,daily:result.daily?.map(d=>({date:d.date,error:d.error,validTarget:d.validTarget,found:d.foundMissingMonthly?.length,notFound:d.notFound?.length})),noCanonicalWrites:true};
 }
 return {status:'BINANCE_GAP_DIAGNOSTICS_NO_NEW_WORK',unresolved:q.rowCount,noCanonicalWrites:true};
}
