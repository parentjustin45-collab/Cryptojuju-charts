/* Frozen listing-aware Bitunix cohort 3. No writes in preflight. */
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {storageState} from './storage-policy.mjs';
export const COHORT3_VERSION='CJ_BITUNIX_COHORT3_20261205_V1';
export const COHORT3_SYMBOLS=Object.freeze(['ATOMUSDT','DOTUSDT','LINKUSDT','LTCUSDT','TRXUSDT']);
export const COHORT3_TARGET=785089;
const TF=Object.freeze({'1d':86400000,'4h':14400000,'1h':3600000,'30m':1800000,'15m':900000});
const START=Date.UTC(2021,10,24),END=Date.UTC(2026,10,24);
const SHA=/^[a-f0-9]{64}$/;
const need=(v,m)=>{if(!v)throw Error(m)};
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const inventory=JSON.parse(readFileSync(new URL('../../research/bitunix-cohort3-preflight-2026-12-05.json',import.meta.url),'utf8'));
const targets=new Map();
need(inventory.sourceRun===47595268459&&inventory.targetBars===COHORT3_TARGET&&inventory.protocolCandidate===COHORT3_VERSION&&inventory.rangeEndMs===END&&inventory.results.length===25,'COHORT3_INVENTORY');
for(const r of inventory.results){const step=TF[r.timeframe],key=r.symbol+'|'+r.timeframe;
 need(COHORT3_SYMBOLS.includes(r.symbol)&&Number.isSafeInteger(step)&&!targets.has(key)&&r.status==='OPEN'&&Number.isSafeInteger(r.launchMs)&&Number.isInteger(r.precision)&&r.precision>=0&&r.precision<=12&&r.first===Math.max(START,Math.ceil(r.launchMs/step)*step+3*step)&&r.end===END&&r.bars===(r.end-r.first)/step&&r.bars>=160&&r.sample?.count===10&&r.sample.stable&&r.sample.continuous&&SHA.test(r.sample.sha),'COHORT3_TARGET');
 targets.set(key,Object.freeze({...r,sample:Object.freeze({...r.sample})}));}
need([...targets.values()].reduce((n,r)=>n+r.bars,0)===COHORT3_TARGET,'COHORT3_COUNT');
export function cohort3Allowed(symbol,timeframe,start,end,anchorBars=0){
 const r=targets.get(symbol+'|'+timeframe),step=TF[timeframe];
 return !!r&&Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start%step===0&&end%step===0&&start>=r.first&&end<=r.end&&end>start&&Number.isInteger(anchorBars)&&anchorBars>=0&&start-anchorBars*step>=Math.ceil(r.launchMs/step)*step;
}
export function cohort3Windows(){
 const jobs=[];
 for(const [timeframe,step] of Object.entries(TF))for(const symbol of COHORT3_SYMBOLS){const t=targets.get(symbol+'|'+timeframe);need(t,'COHORT3_MISSING_TARGET');
  for(let p=t.first;p<t.end;){let bars=Math.min(480,(t.end-p)/step),rem=(t.end-p)/step-bars;if(rem>0&&rem<4)bars-=4-rem;
   const endMs=p+bars*step;need(bars>=4&&bars<=480&&cohort3Allowed(symbol,timeframe,p,endMs,3),'COHORT3_WINDOW');
   jobs.push({id:hash([COHORT3_VERSION,symbol,timeframe,p,endMs]),symbol,timeframe,startMs:p,endMs,bars,launchMs:t.launchMs,priority:jobs.length});p=endMs;}
 }
 need(jobs.reduce((n,j)=>n+j.bars,0)===COHORT3_TARGET,'COHORT3_PLAN_COUNT');return jobs;
}
const jobs=cohort3Windows();
const priorProtocols=['CJ_LEVEL6_EXPANSION_V1','CJ_LEVEL6_EXPANSION_OLDER_V1'];
export async function runCohort3Preflight(db,{fetchImpl=fetch}={}){
 const paused=(status,extra={})=>({status,admissionReady:false,noHistoryWrites:true,noTrading:true,...extra});
 if(process.memoryUsage().rss>350*1024*1024)return paused('COHORT3_PAUSED_MEMORY');
 const tables=await db.query("SELECT to_regclass('public.cj_l6_expansion_windows') AS expansion,to_regclass('public.cj_binance_um_archive_queue') AS binance,to_regclass('public.cj_older_history_windows') AS older");
 if(!tables.rows[0]?.expansion||!tables.rows[0]?.binance||!tables.rows[0]?.older)return paused('COHORT3_WAIT_TABLES');
 const p=await db.query("SELECT protocol,count(*)::int AS windows,count(*) FILTER(WHERE status='VERIFIED')::int AS verified,coalesce(sum(bars),0)::int AS bars FROM cj_l6_expansion_windows WHERE protocol=ANY($1::text[]) GROUP BY protocol",[priorProtocols]);
 const regular=p.rows.find(r=>r.protocol===priorProtocols[0]),older=p.rows.find(r=>r.protocol===priorProtocols[1]);
 if(p.rows.length!==2||!regular||!older||Number(regular.bars)!==638750||Number(older.bars)!==131610||Number(regular.windows)+Number(older.windows)!==1630||p.rows.some(r=>Number(r.verified)!==Number(r.windows)))return paused('COHORT3_WAIT_PREVIOUS');
 const q=await db.query("SELECT count(*)::int AS windows,coalesce(sum(bars),0)::int AS bars,coalesce(sum(bars) FILTER(WHERE status<>'VERIFIED'),0)::int AS remaining FROM cj_l6_expansion_windows WHERE protocol=$1",[COHORT3_VERSION]);
 const s=q.rows[0];need(s&&(Number(s.windows)===0||Number(s.windows)===jobs.length&&Number(s.bars)===COHORT3_TARGET),'COHORT3_QUEUE_SCOPE');
 const remaining=Number(s.windows)===0?COHORT3_TARGET:Number(s.remaining);
 const c=await db.query("SELECT pg_database_size(current_database())::bigint AS bytes,(SELECT coalesce(sum(bars),0)::bigint FROM cj_binance_um_archive_queue WHERE status<>'VERIFIED') AS binance_remaining,(SELECT coalesce(sum(bars),0)::bigint FROM cj_older_history_windows WHERE status<>'VERIFIED') AS older_remaining");
 const x=c.rows[0],b=Number(x.binance_remaining),o=Number(x.older_remaining);
 need([remaining,b,o].every(n=>Number.isSafeInteger(n)&&n>=0),'COHORT3_CAPACITY_COUNTS');
 const additional=(remaining+b+o)*1024+70933480+128*1024*1024;
 const capacity=storageState(Number(x.bytes),undefined,additional);
 const projection={remaining,binanceRemaining:b,olderRemaining:o,projectedBytes:capacity.dbBytes+additional,thresholdBytes:capacity.thresholdBytes,withinGuard:!capacity.warning,estimateOnly:true};
 if(capacity.warning)return paused('COHORT3_CAPACITY_REVIEW',{projection});
 const url=new URL('https://fapi.bitunix.com/api/v1/futures/market/trading_pairs');url.searchParams.set('symbols',COHORT3_SYMBOLS.join(','));
 const read=async()=>{const response=await fetchImpl(url.href,{method:'GET',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(18000)});need(response.ok,'COHORT3_METADATA_HTTP');const j=await response.json();need(['0','200'].includes(String(j.code))&&Array.isArray(j.data),'COHORT3_METADATA_INVALID');return COHORT3_SYMBOLS.map(symbol=>{const a=j.data.filter(r=>r.symbol===symbol);need(a.length===1&&a[0].launchTime!=null&&a[0].quotePrecision!=null,'COHORT3_METADATA_SCOPE');const r=a[0];return {symbol,status:r.symbolStatus,launchMs:Number(r.launchTime),precision:Number(r.quotePrecision)};});};
 const a=await read(),b2=await read();if(hash(a)!==hash(b2)||hash(a)!==inventory.metadataSha256||a.some(r=>{const t=targets.get(r.symbol+'|1d');return r.status!=='OPEN'||r.launchMs!==t.launchMs||r.precision!==t.precision;}))return paused('COHORT3_METADATA_CHANGED',{projection});
 return {status:'COHORT3_READY',admissionReady:true,projection,expectedNewBars:COHORT3_TARGET,metadataSha256:hash(a),noHistoryWrites:true,noTrading:true};
}
