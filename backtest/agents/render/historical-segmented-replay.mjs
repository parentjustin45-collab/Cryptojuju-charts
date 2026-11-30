/* Descriptive baseline per genuinely continuous audited segment. No arbitrary
 * chunk resets, no optimization, no agent export, no orders. Long segments
 * remain explicitly deferred until a stateful or larger isolated runner exists. */
import {createHash} from 'node:crypto';
import {calculateSegmentSignals} from './historical-multiyear-replay.mjs';
import {buildAuditedSegmentManifest,VERSION as INPUT} from './historical-segmented-input.mjs';
import {classifySegmentPivots} from './historical-segmented-pivots.mjs';
export const VERSION='CJ_HISTORICAL_SEGMENTED_REPLAY_V1',MAX_BARS=20000,WARMUP=240;
const sha=x=>createHash('sha256').update(x).digest('hex'),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),need=(x,m)=>{if(!x)throw Error(m)};
const channels=['vector','momentum','speed','cipher','frank_cross','frank_divergence'],horizons=[1,4,12];
export function verifySegmentCandles(m,s,bars){
 need(['BITUNIX','BINANCE_UM'].includes(m.exchange)&&Number.isSafeInteger(m.intervalMs)&&m.intervalMs>0&&Number.isSafeInteger(s.bars)&&s.bars>0&&s.endMs-s.startMs===s.bars*m.intervalMs&&s.startMs>=m.startMs&&s.endMs<=m.endMs&&bars.length===s.bars&&hex(s.sequenceSha256),'REPLAY_SEGMENT_SCOPE');
 const digest=createHash('sha256');
 for(const [i,b] of bars.entries()){
  const v=[b.open,b.high,b.low,b.close,b.volume];
  need(b.time===s.startMs+i*m.intervalMs&&v.every(Number.isFinite)&&b.open>0&&b.low>0&&b.close>0&&b.volume>=0&&b.high>=Math.max(b.open,b.close)&&b.low<=Math.min(b.open,b.close),'REPLAY_SEGMENT_ROW');
  digest.update(sha(JSON.stringify([...(m.exchange==='BINANCE_UM'?[m.exchange]:[]),m.symbol,m.timeframe,b.time,...v]))+'\n');
 }
 need(digest.digest('hex')===s.sequenceSha256,'REPLAY_SEGMENT_SHA');
}
export function measureSegmentEvents(bars,events,{warmup=WARMUP}={}){
 need(Number.isSafeInteger(warmup)&&warmup>=0,'REPLAY_WARMUP');
 const positions=new Map(bars.map((b,i)=>[b.time,i])),results={};
 for(const name of channels){
  const rows=events[name];need(Array.isArray(rows),'REPLAY_CHANNEL');
  const out={signals:rows.length,warmupExcluded:0,eligibleSignals:0,horizons:Object.fromEntries(horizons.map(h=>[h,{samples:0,boundaryExcluded:0,positive:0,sumGrossBps:0,sumMfeBps:0,sumMaeBps:0}]))};
  for(const e of rows){
   const i=positions.get(e.time);need(Number.isInteger(i)&&['long','short'].includes(e.side),'REPLAY_EVENT_SCOPE');
   if(i<warmup){out.warmupExcluded++;continue;}
   out.eligibleSignals++;
   const side=e.side==='long'?1:-1;
   for(const h of horizons){
    const stat=out.horizons[h],end=i+h;
    if(end>=bars.length){stat.boundaryExcluded++;continue;}
    const entry=bars[i+1].open,exit=bars[end].close;let hi=-Infinity,lo=Infinity;
    for(let j=i+1;j<=end;j++){hi=Math.max(hi,bars[j].high);lo=Math.min(lo,bars[j].low);}
    const gross=10000*side*(exit-entry)/entry;
    stat.samples++;stat.positive+=Number(gross>0);stat.sumGrossBps+=gross;stat.sumMfeBps+=10000*Math.max(0,side===1?hi-entry:entry-lo)/entry;stat.sumMaeBps+=10000*Math.max(0,side===1?entry-lo:hi-entry)/entry;
   }
  }
  results[name]=out;
 }
 return results;
}
export function replayVerifiedSegment(m,s,bars,{priceStep,priceStepSource}={}){
 need(s.bars<=MAX_BARS&&s.bars>WARMUP+30,'REPLAY_SEGMENT_SIZE_UNSUPPORTED');
 need(Number.isFinite(priceStep)&&priceStep>0&&priceStep<=10000&&typeof priceStepSource==='string'&&priceStepSource.length>0&&priceStepSource.length<=200,'REPLAY_PRICE_STEP_REQUIRED');
 verifySegmentCandles(m,s,bars);
 const {events,prefixChecks}=calculateSegmentSignals(bars,{priceStep});
 need(prefixChecks>0,'REPLAY_NO_CAUSAL_CHECKS');
 const result={protocol:VERSION,status:'SEGMENT_DESCRIPTIVE_BASELINE',exchange:m.exchange,symbol:m.symbol,timeframe:m.timeframe,manifestSha256:m.manifestSha256,segment:s,priceStep,priceStepSource,warmupBars:WARMUP,causalPrefixChecks:prefixChecks,indicators:measureSegmentEvents(bars,events),pivotDiagnostics:classifySegmentPivots(bars,events,{warmup:WARMUP}),events,execution:'confirmed close, next open, fixed horizon close; no cross-gap outcomes',feesIncluded:false,holdoutPolicy:'DESCRIPTIVE_ONLY_NO_TUNING_OR_AGENT_EXPORT',noTrading:true,noPromotion:true,noCrossGapReplay:true};
 return {...result,reportSha256:sha(JSON.stringify(result))};
}
export async function runAuditedSegmentReplay(db,{exchange,symbol,timeframe,segmentIndex,priceStep,priceStepSource,env=process.env}={}){
 if(env.CJ_HISTORICAL_SEGMENTED_REPLAY_ENABLED!=='1')return {status:'SEGMENT_REPLAY_DISABLED',noTrading:true};
 const m=await buildAuditedSegmentManifest(db,{exchange,symbol,timeframe,env});
 if(m.status!=='AUDITED_SEGMENT_MANIFEST_VERIFIED')return m;
 const {manifestSha256,...body}=m;need(m.protocol===INPUT&&sha(JSON.stringify(body))===manifestSha256,'REPLAY_MANIFEST_SHA');
 need(Number.isSafeInteger(segmentIndex)&&segmentIndex>=0&&segmentIndex<m.segments.length,'REPLAY_SEGMENT_INDEX');
 const s=m.segments[segmentIndex];
 if(s.bars>MAX_BARS)return {status:'SEGMENT_REPLAY_DEFERRED_LARGE_CONTINUOUS_RANGE',bars:s.bars,limit:MAX_BARS,manifestSha256,noTrading:true};
 if(s.bars<=WARMUP+30)return {status:'SEGMENT_REPLAY_INSUFFICIENT_WARMUP',bars:s.bars,manifestSha256,noTrading:true};
 const table=exchange==='BINANCE_UM'?'cj_binance_um_candles':'cj_historical_candles',bars=[];
 for(let next=s.startMs;next<s.endMs;){
  if(process.memoryUsage().rss>=240*1048576)return {status:'SEGMENT_REPLAY_PAUSED_MEMORY',noTrading:true};
  const n=Math.min(1000,(s.endMs-next)/m.intervalMs),q=await db.query("SELECT open_ms,open_price,high_price,low_price,close_price,volume FROM "+table+" WHERE symbol=$1 AND timeframe=$2 AND open_ms>=$3 AND open_ms<$4 ORDER BY open_ms LIMIT $5",[symbol,timeframe,next,s.endMs,n]);
  need(q.rows.length===n,'REPLAY_SEGMENT_MISSING_PAGE');
  for(const r of q.rows){need(Number(r.open_ms)===next,'REPLAY_SEGMENT_PAGE_GAP');bars.push({time:next,open:Number(r.open_price),high:Number(r.high_price),low:Number(r.low_price),close:Number(r.close_price),volume:Number(r.volume)});next+=m.intervalMs;}
 }
 if(process.memoryUsage().rss>=240*1048576)return {status:'SEGMENT_REPLAY_PAUSED_MEMORY',noTrading:true};
 return replayVerifiedSegment(m,s,bars,{priceStep,priceStepSource});
}
