/* Human screenshot evidence: OHLC only; volumes rounded; axis and tooltip differ by 1h.
 * No timezone assumption or canonical writes. */
import {createHash} from 'node:crypto';
import {GAPS} from './older-pepe-gap-probe.mjs';
import {makeBitunixFetchPage} from '../../bitunix-adapter.mjs';
import {storageState} from './storage-policy.mjs';
const VERSION='CJ_OLDER_PEPE_SCREEN_PROBE_V1',sha=x=>createHash('sha256').update(x).digest('hex'),need=(v,m)=>{if(!v)throw Error(m)};
export const REFERENCES=Object.freeze({
 '30m':{open:0.0094621,high:0.0094621,low:0.0094079,close:0.0094545,displayVolumeMillions:134.83,axis:'2024-05-19 02:30',tooltip:'2024-05-19 03:30'},
 '15m':{open:0.0143252,high:0.0145787,low:0.0142875,close:0.0145559,displayVolumeMillions:201.56,axis:'2024-05-30 16:15',tooltip:'2024-05-30 17:15'}
});
const fields=['open','high','low','close'];
export function compareScreen(row,ref){
 const matches=fields.filter(k=>row[k]!==null&&row[k]!==undefined&&String(row[k]).trim()!==''&&Number.isFinite(Number(row[k]))&&Math.abs(Number(row[k])-ref[k])<0.00000005);
 const v=Number(row.volume);
 return {time:row.time,utc:new Date(row.time).toISOString(),ohlcMatches:matches.length,fieldsMatched:matches,roundedVolumeMatch:Number.isFinite(v)&&Math.abs(v/1000000-ref.displayVolumeMillions)<0.005,values:Object.fromEntries([...fields,'volume'].map(k=>[k,row[k]]))};
}
export async function probeScreen(timeframe,{fetchPage=makeBitunixFetchPage({fetchImpl:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(8000)})})}={}){
 const t=GAPS[timeframe],ref=REFERENCES[timeframe],step=timeframe==='30m'?1800000:900000;need(ref&&Number.isSafeInteger(t),'SCREEN_SCOPE');
 const samples=[];
 for(const pad of [0,2]){
  const startTime=t-3600000-pad*step,endTime=t+3600000+(pad+1)*step,limit=(endTime-startTime)/step;
  try{const rows=await fetchPage({symbol:'1000PEPEUSDT',interval:timeframe,startTime,endTime,limit});need(Array.isArray(rows)&&rows.length<=limit,'SCREEN_PAGE_SCOPE');
   samples.push({pad,startTime,endTime,rows,comparisons:rows.filter(r=>Number.isSafeInteger(r.time)&&r.time>=t-3600000&&r.time<=t+3600000).map(r=>compareScreen(r,ref))});
  }catch(e){samples.push({pad,error:String(e.message).slice(0,160)});}
 }
 const first=samples[0].comparisons??[],second=samples[1].comparisons??[];
 const exact=first.filter(x=>x.ohlcMatches===4&&second.some(y=>y.time===x.time&&y.ohlcMatches===4));
 const best=[...first,...second].sort((a,b)=>b.ohlcMatches-a.ohlcMatches).slice(0,6);
 return {timeframe,time:t,reference:ref,samples,exactRepeatableMatches:exact,bestMatches:best,classification:exact.length===1?'UNIQUE_OHLC_MATCH_REQUIRES_TIMEZONE_CONFIRMATION':exact.length?'MULTIPLE_OHLC_MATCHES':'NO_REPEATABLE_OHLC_MATCH',noCanonicalWrites:true,noRetryReset:true,noTrading:true};
}
export async function runPepeScreenProbe(db,{env=process.env,fetchPage}={}){
 if(env.CJ_OLDER_PEPE_SCREEN_PROBE_ENABLED!=='1')return {status:'SCREEN_PROBE_DISABLED'};
 if(process.memoryUsage().rss>280*1048576)return {status:'PAUSED_MEMORY'};
 const cap=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');if(storageState(Number(cap.rows[0]?.bytes)).warning)return {status:'PAUSED_STORAGE'};
 await db.query("CREATE TABLE IF NOT EXISTS cj_older_pepe_screen_probes (id char(64) PRIMARY KEY,status text NOT NULL,report text,report_sha256 char(64),created_at timestamptz NOT NULL DEFAULT now())");
 const q=await db.query("SELECT trim(id) AS id,timeframe,start_ms,end_ms,bars FROM cj_older_history_windows WHERE symbol='1000PEPEUSDT' AND timeframe IN ('30m','15m') AND status IN ('RETRY','BLOCKED') ORDER BY priority");
 for(const j of q.rows){
  const t=GAPS[j.timeframe];if(!(t>=Number(j.start_ms)&&t<Number(j.end_ms)&&Number(j.bars)===480))continue;
  const id=sha(JSON.stringify([VERSION,j.id,t,REFERENCES[j.timeframe]]));
  const claim=await db.query("INSERT INTO cj_older_pepe_screen_probes(id,status) VALUES($1,'PROBING') ON CONFLICT DO NOTHING RETURNING id",[id]);if(!claim.rowCount)continue;
  const result=await probeScreen(j.timeframe,{fetchPage}),report={version:VERSION,id,windowId:j.id,...result},raw=JSON.stringify(report),digest=sha(raw);
  const save=await db.query("UPDATE cj_older_pepe_screen_probes SET status='COMPLETE',report=$2,report_sha256=$3 WHERE id=$1 AND status='PROBING'",[id,raw,digest]);need(save.rowCount===1,'SCREEN_SAVE');
  const back=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_older_pepe_screen_probes WHERE id=$1',[id]);need(back.rowCount===1&&back.rows[0].sha===digest&&sha(back.rows[0].report)===digest,'SCREEN_READBACK');
  const {samples,...summary}=result;return {status:'SCREEN_PROBE_VERIFIED',reportSha256:digest,...summary};
 }
 return {status:'SCREEN_PROBES_NO_NEW_WORK',noCanonicalWrites:true};
}
