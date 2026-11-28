/* Read-only targeted investigation: two known gaps, no synthetic bars. */
import {createHash} from 'node:crypto';
import {extensionWindows,VERSION as PROTOCOL} from './older-history-worker.mjs';
import {VERSION as DIAGNOSTIC} from './older-history-diagnostic.mjs';
import {makeBitunixFetchPage} from '../../bitunix-adapter.mjs';
import {VERIFIED_INTERVALS} from '../research-batch.mjs';
import {storageState} from './storage-policy.mjs';
const VERSION='CJ_OLDER_PEPE_GAP_PROBE_V1',sha=x=>createHash('sha256').update(x).digest('hex'),need=(v,m)=>{if(!v)throw Error(m)};
export const GAPS=Object.freeze({'30m':1716085800000,'15m':1717085700000});
const fields=['open','high','low','close','volume'];
function signature(r){if(!r||!fields.every(k=>r[k]!==null&&r[k]!==undefined&&Number.isFinite(Number(r[k]))))return null;const x=fields.map(k=>Number(r[k]));return x.slice(0,4).every(v=>v>0)&&x[4]>=0&&x[1]>=x[2]?JSON.stringify([r.time,...x]):null;}
export async function probeGap(timeframe,{fetchPage=makeBitunixFetchPage({fetchImpl:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(10000)})})}={}){
 const time=GAPS[timeframe],step=VERIFIED_INTERVALS[timeframe];need(Number.isSafeInteger(time),'PEPE_GAP_SCOPE');
 const samples=[];
 // Same missing timestamp is placed at different positions in short REST pages.
 for(const [before,after] of [[0,0],[1,1],[4,0],[0,4]]){
  for(let trial=1;trial<=2;trial++){
   const startTime=time-before*step,endTime=time+(after+1)*step,limit=before+after+1;
   try{
    const rows=await fetchPage({symbol:'1000PEPEUSDT',interval:timeframe,startTime,endTime,limit});
    need(Array.isArray(rows)&&rows.length<=limit,'PEPE_GAP_PAGE_SCOPE');
    const targets=rows.filter(r=>r.time===time),next=rows.filter(r=>r.time===time+step);
    samples.push({before,after,trial,startTime,endTime,limit,rows,targets,next,error:null});
   }catch(e){samples.push({before,after,trial,startTime,endTime,limit,rows:[],targets:[],next:[],error:String(e.message).slice(0,160)});}
  }
 }
 const observed=samples.flatMap(x=>x.targets),sig=observed.map(signature),next=samples.flatMap(x=>x.next),ns=next.map(signature);
 const conflict=samples.some(x=>x.targets.length>1||x.next.length>1)||sig.includes(null)||new Set(sig).size>1||ns.includes(null)||new Set(ns).size>1;
 const completePair=samples.some((x,i)=>i%2===0&&x.targets.length===1&&samples[i+1].targets.length===1&&!x.error&&!samples[i+1].error);
 const classification=conflict?'CONFLICTING_OR_INVALID_SOURCE':completePair?'TARGET_RETURNED_REPEATABLE_REQUIRES_FULL_WINDOW_PROOF':observed.length?'TARGET_RETURNED_NOT_REPEATABLE':samples.some(x=>x.error)?'TARGET_NOT_RETURNED_WITH_REQUEST_ERRORS':'TARGET_NOT_RETURNED_IN_ANY_LAYOUT';
 return {timeframe,time,utc:new Date(time).toISOString(),classification,requests:samples.length,targetObservations:observed.length,nextObservations:next.length,uniqueTargetValues:new Set(sig).size,uniqueNextValues:new Set(ns).size,samples,noCanonicalWrites:true,noRetryReset:true,noTrading:true};
}
export async function runPepeGapProbe(db,{env=process.env,fetchPage}={}){
 if(env.CJ_OLDER_PEPE_GAP_PROBE_ENABLED!=='1')return {status:'PEPE_GAP_PROBE_DISABLED'};
 if(process.memoryUsage().rss>280*1048576)return {status:'PAUSED_MEMORY'};
 const cap=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');if(storageState(Number(cap.rows[0]?.bytes)).warning)return {status:'PAUSED_STORAGE'};
 await db.query("CREATE TABLE IF NOT EXISTS cj_older_pepe_gap_probes (id char(64) PRIMARY KEY,report text,report_sha256 char(64),status text NOT NULL,created_at timestamptz NOT NULL DEFAULT now())");
 const q=await db.query("SELECT trim(id) AS id,timeframe,status,start_ms,end_ms,bars FROM cj_older_history_windows WHERE protocol=$1 AND symbol='1000PEPEUSDT' AND timeframe IN ('30m','15m') AND status IN ('RETRY','BLOCKED') ORDER BY priority",[PROTOCOL]);
 const plan=new Map(extensionWindows().map(x=>[x.id,x]));
 for(const x of q.rows){
  const j=plan.get(x.id),time=GAPS[x.timeframe];need(j&&j.timeframe===x.timeframe&&j.startMs===Number(x.start_ms)&&j.endMs===Number(x.end_ms)&&j.bars===x.bars&&time>=j.startMs&&time<j.endMs,'PEPE_GAP_WINDOW_SCOPE');
  const d=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_older_pepe_diagnostics WHERE id=$1',[sha(JSON.stringify([DIAGNOSTIC,j.id]))]);
  if(!d.rowCount)continue;
  need(sha(d.rows[0].report)===d.rows[0].sha,'PEPE_GAP_DIAGNOSTIC_SHA');
  const diag=JSON.parse(d.rows[0].report);need(diag.version===DIAGNOSTIC&&diag.window.id===j.id&&diag.noCanonicalWrites===true&&diag.first.missing.some(m=>m.time===time&&!m.anchor)&&diag.alternate.missing.some(m=>m.time===time&&!m.anchor),'PEPE_GAP_DIAGNOSTIC_SCOPE');
  const id=sha(JSON.stringify([VERSION,j.id,time]));
  const claim=await db.query("INSERT INTO cj_older_pepe_gap_probes(id,status) VALUES($1,'PROBING') ON CONFLICT DO NOTHING RETURNING id",[id]);
  if(!claim.rowCount)continue;
  const r=await probeGap(j.timeframe,{fetchPage});
  const report={version:VERSION,id,window:j,diagnosticSha256:d.rows[0].sha,...r};
  const body=JSON.stringify(report),digest=sha(body);need(Buffer.byteLength(body)<100000,'PEPE_GAP_REPORT_SIZE');
  const saved=await db.query("UPDATE cj_older_pepe_gap_probes SET status='COMPLETE',report=$2,report_sha256=$3 WHERE id=$1 AND status='PROBING' RETURNING id",[id,body,digest]);need(saved.rowCount===1,'PEPE_GAP_SAVE');
  const back=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_older_pepe_gap_probes WHERE id=$1',[id]);need(back.rowCount===1&&back.rows[0].sha===digest&&sha(back.rows[0].report)===digest,'PEPE_GAP_READBACK');
  return {status:'PEPE_GAP_PROBE_VERIFIED',reportSha256:digest,...report};
 }
 return {status:'PEPE_GAP_PROBES_NO_NEW_WORK',unresolved:q.rowCount,noCanonicalWrites:true};
}
