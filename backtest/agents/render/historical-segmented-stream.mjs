/* Audit-gated adapter for the existing stateful streaming engine.
 * This does not reimplement indicators, pivot labels, or simulations.
 * A fresh engine per actual segment; SQL pages never reset its state.
 * No report is published until the complete segment hash matches the manifest. */
import {createHash} from 'node:crypto';
import {streamVerifiedPeriod} from './streaming-period.mjs';
import {VERSION as ENGINE,CHANNELS} from './streaming-originals.mjs';
import {createFrozenEvaluation,VERSION as FROZEN,KEYS} from './streaming-frozen.mjs';
import {PROTOCOL} from './prospective-validation.mjs';
import {classifySegmentPivots} from './historical-segmented-pivots.mjs';
import {createCompactPivotObserver,MAX_BARS as MAX_COMPACT_PIVOT_BARS} from './historical-segmented-pivot-compact.mjs';
export {MAX_COMPACT_PIVOT_BARS};
import {buildAuditedSegmentManifest,VERSION as INPUT} from './historical-segmented-input.mjs';
import {heldAnomalies} from './historical-anomaly-registry.mjs';
import {VERIFIED_INTERVALS} from '../research-batch.mjs';
export const VERSION='CJ_AUDITED_SEGMENT_STREAM_V1';
export const EVALUATION='CJ_AUDITED_SEGMENT_FROZEN_EVALUATION_V1',MAX_PIVOT_BUFFER=5000;
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex'),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),need=(v,m)=>{if(!v)throw Error(m)};
export function verifyStreamManifest(m){
 const {manifestSha256,...body}=m;
 need(m.protocol===INPUT&&m.status==='AUDITED_SEGMENT_MANIFEST_VERIFIED'&&hex(manifestSha256)&&sha(body)===manifestSha256&&hex(m.auditPlanSha256)&&m.noSyntheticBars===true&&m.noCrossGapReplay===true&&m.noTrading===true&&m.noPromotion===true,'SEGMENT_STREAM_MANIFEST');
 const step=VERIFIED_INTERVALS[m.timeframe];
 need(['BITUNIX','BINANCE_UM'].includes(m.exchange)&&step&&m.intervalMs===step&&Number.isSafeInteger(m.startMs)&&Number.isSafeInteger(m.endMs)&&m.startMs%step===0&&m.endMs%step===0&&m.endMs>m.startMs&&m.targetBars===(m.endMs-m.startMs)/step&&Array.isArray(m.segments)&&Array.isArray(m.gaps),'SEGMENT_STREAM_SCOPE');
 let next=m.startMs,verified=0,excluded=0,previousSegment=false;
 const items=[...m.segments.map(s=>({type:'segment',start:s.startMs,end:s.endMs,s})),...m.gaps.map(g=>({type:'gap',start:g.time,end:g.time+step,g}))].sort((a,b)=>a.start-b.start);
 for(const item of items){
  need(item.start===next&&Number.isSafeInteger(item.end)&&item.end>item.start&&item.end%step===0,'SEGMENT_STREAM_COVERAGE');
  if(item.type==='segment'){
   need(!previousSegment&&item.s.bars===(item.end-item.start)/step&&hex(item.s.sequenceSha256),'SEGMENT_STREAM_ARTIFICIAL_SPLIT');
   verified+=item.s.bars;previousSegment=true;
  }else{need(hex(item.g.anomalyId),'SEGMENT_STREAM_HOLD');excluded++;previousSegment=false;}
  next=item.end;
 }
 need(next===m.endMs&&verified===m.verifiedBars&&excluded===m.excludedBars&&verified+excluded===m.targetBars,'SEGMENT_STREAM_COUNTS');
 return m;
}
export async function replayManifestSegment(db,m,{segmentIndex,priceStep,priceStepSource,pageSize=1000,memoryBytes=()=>process.memoryUsage().rss,mode='original'}={}){
 verifyStreamManifest(m);
 need(Number.isSafeInteger(segmentIndex)&&segmentIndex>=0&&segmentIndex<m.segments.length,'SEGMENT_STREAM_INDEX');
 need(Number.isFinite(priceStep)&&priceStep>0&&typeof priceStepSource==='string'&&priceStepSource.length>0&&priceStepSource.length<=200,'SEGMENT_STREAM_PRICE_STEP');
 need(['original','frozen'].includes(mode),'SEGMENT_STREAM_MODE');
 const s=m.segments[segmentIndex],exchange=m.exchange==='BITUNIX'?'Bitunix':'Binance',frozen=mode==='frozen';
 if(frozen&&s.bars<=PROTOCOL.warmupBars)return {status:'SEGMENT_FROZEN_INSUFFICIENT_WARMUP',bars:s.bars,requiredWarmup:PROTOCOL.warmupBars,noTrading:true};
 const bufferPivots=frozen&&s.bars>PROTOCOL.warmupBars+30&&s.bars<=MAX_PIVOT_BUFFER;
 const holds=()=>heldAnomalies(db,{exchange:m.exchange,symbol:m.symbol,timeframe:m.timeframe,startMs:s.startMs,endMs:s.endMs});
 const guard=()=>{const n=memoryBytes();need(Number.isFinite(n)&&n>=0&&n<240*1048576,'SEGMENT_STREAM_MEMORY_GUARD');};
 try{
  guard();
  need((await holds()).length===0,'SEGMENT_STREAM_NEW_HOLD');
  const compact=frozen&&s.bars>MAX_PIVOT_BUFFER&&s.bars<=MAX_COMPACT_PIVOT_BARS?createCompactPivotObserver({bars:s.bars,warmup:PROTOCOL.warmupBars,intervalMs:m.intervalMs}):null;
  let rows=0,lastTime=null;
  const bars=[],events=Object.fromEntries(CHANNELS.map(ch=>[ch,[]]));
  const replay=await streamVerifiedPeriod(db,{exchange,symbol:m.symbol,timeframe:m.timeframe,startMs:s.startMs,endMs:s.endMs,priceStep,pageSize,...(frozen?{replayFactory:opts=>createFrozenEvaluation({...opts,startIndex:PROTOCOL.warmupBars})}:{}),onRow:(out,b)=>{
   rows++;lastTime=b.time;
   if(bufferPivots){bars.push(b);for(const ch of CHANNELS)events[ch].push(...out[ch+'|original']);}
   if(compact)compact.consume(b,Object.fromEntries(CHANNELS.map(ch=>[ch,out[ch+'|original']])));
   if(rows%1000===0)guard();
  }});
  guard();
  need(replay.version===(frozen?FROZEN:ENGINE)&&replay.bars===s.bars&&rows===s.bars&&lastTime===s.endMs-m.intervalMs&&replay.sequenceSha256===s.sequenceSha256&&(frozen?KEYS:CHANNELS).every(ch=>Number.isSafeInteger(replay.counts[ch])&&hex(replay.eventSha256[ch])),'SEGMENT_STREAM_AUDIT_MISMATCH');
  need((await holds()).length===0,'SEGMENT_STREAM_NEW_HOLD');
  if(frozen){
   need(KEYS.every(k=>Array.isArray(replay.simulations[k])&&replay.simulations[k].length===PROTOCOL.costs.length&&replay.simulations[k].every((v,i)=>v.cost===PROTOCOL.costs[i].id)),'SEGMENT_FROZEN_SIMULATION_SCOPE');
   let pivots={status:s.bars<=PROTOCOL.warmupBars+30?'INSUFFICIENT_PIVOT_CONTEXT':'DEFERRED_LARGE_SEGMENT',bufferLimit:MAX_PIVOT_BUFFER};
   if(bufferPivots){
    guard();const p=classifySegmentPivots(bars,events,{warmup:PROTOCOL.warmupBars});guard();
    need(CHANNELS.every(ch=>p.channels[ch].counts.events===replay.counts[ch+'|original']),'SEGMENT_FROZEN_PIVOT_COUNTS');
    pivots={status:'ORIGINAL_PIVOT_COUNTS_VERIFIED',protocol:p.protocol,spec:p.spec,channels:Object.fromEntries(CHANNELS.map(ch=>[ch,p.channels[ch].counts]))};
   }
   if(compact){guard();pivots=compact.finish();guard();need(CHANNELS.every(ch=>pivots.channels[ch].events===replay.counts[ch+'|original']),'SEGMENT_FROZEN_PIVOT_COUNTS');}
   const result={protocol:EVALUATION,status:'AUDITED_SEGMENT_FROZEN_EVALUATION_VERIFIED',engine:FROZEN,simulationProtocol:PROTOCOL.id,manifestSha256:m.manifestSha256,auditPlanSha256:m.auditPlanSha256,exchange:m.exchange,symbol:m.symbol,timeframe:m.timeframe,segmentIndex,segment:s,priceStep,priceStepSource,warmupBars:PROTOCOL.warmupBars,costs:PROTOCOL.costs,maxHoldingBars:PROTOCOL.maxHoldingBars,counts:replay.counts,eventSha256:replay.eventSha256,warningStats:replay.warningStats,simulations:replay.simulations,pivotDiagnostics:pivots,scope:'FROZEN_RETROSPECTIVE_DESCRIPTIVE_ONLY',limitations:PROTOCOL.limitations,independentSegmentCapital:true,noPortfolioAggregation:true,noTrainingExport:true,noTuning:true,noSyntheticBars:true,noCrossGapReplay:true,noTrading:true,noPromotion:true};
   // Do not silently turn overflow or nonfinite simulation values into JSON null.
   JSON.stringify(result,(_k,v)=>{if(typeof v==='number')need(Number.isFinite(v),'SEGMENT_FROZEN_NONFINITE');return v;});
   return {...result,reportSha256:sha(result),pages:replay.pages};
  }
  const result={protocol:VERSION,status:'AUDITED_SEGMENT_STREAM_VERIFIED',engine:ENGINE,manifestSha256:m.manifestSha256,auditPlanSha256:m.auditPlanSha256,exchange:m.exchange,symbol:m.symbol,timeframe:m.timeframe,segmentIndex,segment:s,priceStep,priceStepSource,counts:replay.counts,eventSha256:replay.eventSha256,stateWindowSizes:replay.stateWindowSizes,scope:'ORIGINAL_SIGNAL_HASHES_ONLY',noTrainingExport:true,noSyntheticBars:true,noCrossGapReplay:true,noTrading:true,noPromotion:true};
  return {...result,reportSha256:sha(result),pages:replay.pages};
 }catch(e){if(e.message==='SEGMENT_STREAM_MEMORY_GUARD')return {status:'SEGMENT_STREAM_PAUSED_MEMORY',noTrading:true};throw e;}
}
export async function runAuditedSegmentStream(db,{exchange,symbol,timeframe,env=process.env,...opts}={}){
 if(env.CJ_HISTORICAL_SEGMENT_STREAM_ENABLED!=='1')return {status:'SEGMENT_STREAM_DISABLED',noTrading:true};
 if(opts.mode==='frozen'&&env.CJ_HISTORICAL_SEGMENT_FROZEN_ENABLED!=='1')return {status:'SEGMENT_FROZEN_DISABLED',noTrading:true};
 const m=await buildAuditedSegmentManifest(db,{exchange,symbol,timeframe,env});
 if(m.status!=='AUDITED_SEGMENT_MANIFEST_VERIFIED')return m;
 return replayManifestSegment(db,m,opts);
}
