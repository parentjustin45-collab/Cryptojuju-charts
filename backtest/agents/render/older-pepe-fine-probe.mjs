/* Read-only investigation of the two known PEPE gaps via official 1m/5m.
 * A derived aggregate is evidence only, never an original exchange candle. */
import {createHash} from 'node:crypto';
import {GAPS} from './older-pepe-gap-probe.mjs';
import {makeBitunixFetchPage} from '../../bitunix-adapter.mjs';
import {storageState} from './storage-policy.mjs';
const VERSION='CJ_OLDER_PEPE_FINE_PROBE_V1',sha=x=>createHash('sha256').update(x).digest('hex'),need=(v,m)=>{if(!v)throw Error(m)};
const fields=['open','high','low','close','volume'];
export function inspectFine(rows,start,end,step){
 const seen=new Map(),invalid=[];
 for(const r of rows){
  const vals=fields.map(k=>Number(r[k])),[o,h,l,c,v]=vals;
  if(!Number.isSafeInteger(r.time)||r.time<start||r.time>=end||(r.time-start)%step||seen.has(r.time)||!fields.every(k=>r[k]!==null&&r[k]!==undefined&&String(r[k]).trim()!=='')||!vals.every(Number.isFinite)||Math.min(o,l,c)<=0||h<Math.max(o,c)||l>Math.min(o,c)||v<0){invalid.push(r.time);continue;}
  seen.set(r.time,{time:r.time,open:o,high:h,low:l,close:c,volume:v});
 }
 const missing=[];for(let t=start;t<end;t+=step)if(!seen.has(t))missing.push(t);
 const sorted=[...seen.values()].sort((a,b)=>a.time-b.time),complete=!invalid.length&&!missing.length;
 const aggregate=complete?{time:start,open:sorted[0].open,high:Math.max(...sorted.map(r=>r.high)),low:Math.min(...sorted.map(r=>r.low)),close:sorted.at(-1).close,volume:sorted.reduce((n,r)=>n+r.volume,0)}:null;
 return {expected:(end-start)/step,count:sorted.length,missing,invalid,complete,aggregate,sequenceSha256:sha(JSON.stringify(sorted))};
}
export async function probeFine(timeframe,{fetchPage=makeBitunixFetchPage({fetchImpl:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(8000)})})}={}){
 const t=GAPS[timeframe],duration=timeframe==='30m'?1800000:900000;need(Number.isSafeInteger(t),'FINE_SCOPE');
 const samples=[],summaries=[];
 for(const [interval,step] of [['1m',60000],['5m',300000]]){
  for(const pad of [0,2]){
   try{
    const startTime=t-pad*step,endTime=t+duration+pad*step,limit=(endTime-startTime)/step;
    const rows=await fetchPage({symbol:'1000PEPEUSDT',interval,startTime,endTime,limit});
    need(Array.isArray(rows)&&rows.length<=limit,'FINE_PAGE_SCOPE');
    const target=rows.filter(r=>r.time>=t&&r.time<t+duration);
    samples.push({interval,pad,startTime,endTime,rows,inspection:inspectFine(target,t,t+duration,step)});
   }catch(e){samples.push({interval,pad,error:String(e.message).slice(0,160)});}
  }
  const [a,b]=samples.filter(x=>x.interval===interval),x=a.inspection,y=b.inspection;
  const stable=!!(x?.complete&&y?.complete&&x.sequenceSha256===y.sequenceSha256);
  summaries.push({interval,stable,expected:duration/step,counts:[x?.count??null,y?.count??null],missing:[x?.missing??null,y?.missing??null],invalid:[x?.invalid??null,y?.invalid??null],errors:[a.error??null,b.error??null],aggregate:stable?x.aggregate:null});
 }
 const [a,b]=summaries;
 const near=(x,y)=>Math.abs(x-y)<=Math.max(1e-12,Math.abs(x)*1e-10,Math.abs(y)*1e-10);
 const agree=a.stable&&b.stable&&fields.every(k=>near(a.aggregate[k],b.aggregate[k]));
 return {symbol:'1000PEPEUSDT',timeframe,time:t,utc:new Date(t).toISOString(),samples,summaries,classification:agree?'CONSISTENT_DERIVED_CANDIDATE_ONLY':a.stable||b.stable?'PARTIAL_OR_CONFLICTING_FINE_EVIDENCE':'NO_COMPLETE_REPEATABLE_FINE_SOURCE',crossResolutionAgreement:agree,noCanonicalWrites:true,noRetryReset:true,noTrading:true,derivedNotOriginal:true};
}
export async function runPepeFineProbe(db,{env=process.env,fetchPage}={}){
 if(env.CJ_OLDER_PEPE_FINE_PROBE_ENABLED!=='1')return {status:'PEPE_FINE_PROBE_DISABLED'};
 if(process.memoryUsage().rss>280*1048576)return {status:'PAUSED_MEMORY'};
 const cap=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');if(storageState(Number(cap.rows[0]?.bytes)).warning)return {status:'PAUSED_STORAGE'};
 await db.query("CREATE TABLE IF NOT EXISTS cj_older_pepe_fine_probes (id char(64) PRIMARY KEY,status text NOT NULL,report text,report_sha256 char(64),created_at timestamptz NOT NULL DEFAULT now())");
 const q=await db.query("SELECT trim(id) AS id,timeframe,start_ms,end_ms,bars FROM cj_older_history_windows WHERE symbol='1000PEPEUSDT' AND timeframe IN ('30m','15m') AND status IN ('RETRY','BLOCKED') ORDER BY priority");
 for(const j of q.rows){
  const t=GAPS[j.timeframe];if(!(t>=Number(j.start_ms)&&t<Number(j.end_ms)&&Number(j.bars)===480))continue;
  const id=sha(JSON.stringify([VERSION,j.id,t]));
  const claim=await db.query("INSERT INTO cj_older_pepe_fine_probes(id,status) VALUES($1,'PROBING') ON CONFLICT DO NOTHING RETURNING id",[id]);if(!claim.rowCount)continue;
  const result=await probeFine(j.timeframe,{fetchPage}),report={version:VERSION,id,windowId:j.id,...result},body=JSON.stringify(report),digest=sha(body);need(Buffer.byteLength(body)<200000,'FINE_REPORT_SIZE');
  const saved=await db.query("UPDATE cj_older_pepe_fine_probes SET status='COMPLETE',report=$2,report_sha256=$3 WHERE id=$1 AND status='PROBING'",[id,body,digest]);need(saved.rowCount===1,'FINE_SAVE');
  const back=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_older_pepe_fine_probes WHERE id=$1',[id]);need(back.rowCount===1&&back.rows[0].sha===digest&&sha(back.rows[0].report)===digest,'FINE_READBACK');
  const {samples,...summary}=result;return {status:'PEPE_FINE_PROBE_VERIFIED',reportSha256:digest,...summary};
 }
 return {status:'PEPE_FINE_PROBES_NO_NEW_WORK',noCanonicalWrites:true};
}
