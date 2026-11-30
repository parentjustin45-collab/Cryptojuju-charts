/* Retrospective pivot labels for one audited continuous segment only.
 * Frozen original pivot geometry; labels are never indicator inputs.
 * Descriptive archive, no training export or performance certification. */
import {atr14,findPivots,SPEC,CHANNELS} from './state-pivot-observer.mjs';
const WARMUP=240;
export const VERSION='CJ_SEGMENT_PIVOT_DIAGNOSTICS_V1';
const need=(v,m)=>{if(!v)throw Error(m)};
export function classifySegmentPivots(bars,events,{warmup=WARMUP}={}){
 need(Number.isSafeInteger(warmup)&&warmup>=WARMUP&&bars.length>warmup+30,'SEGMENT_PIVOT_CONTEXT');
 const atr=atr14(bars),index=new Map(bars.map((b,i)=>[b.time,i]));
 need(index.size===bars.length,'SEGMENT_PIVOT_DUPLICATE_TIME');
 const pivots=findPivots(bars,atr,warmup,bars.length),bySide={long:new Map(),short:new Map()};
 for(const p of pivots)bySide[p.side].set(p.index,p);
 const channels={};
 for(const channel of CHANNELS){
  const rows=events[channel];need(Array.isArray(rows),'SEGMENT_PIVOT_CHANNEL');
  const labels=[],candidates=[],near=new Set(),usedEvents=new Set(),usedPivots=new Set(),eligible=[];
  const counts={events:rows.length,warmupExcluded:0,edgeExcluded:0,eligible:0,early:0,onPivot:0,late:0,redundant:0,outsidePivot:0,pivots:pivots.length,missed:0};
  for(const [e,evt] of rows.entries()){
   const i=index.get(evt.time);need(Number.isInteger(i)&&['long','short'].includes(evt.side),'SEGMENT_PIVOT_EVENT');
   if(i<warmup){counts.warmupExcluded++;continue;}
   // Full candidate and prominence context on both sides of the event.
   if(i<warmup+18||i>=bars.length-18||!(atr[i]>0)){counts.edgeExcluded++;continue;}
   eligible.push(e);counts.eligible++;
   for(let d=-SPEC.matchBars;d<=SPEC.matchBars;d++){
    const p=bySide[evt.side].get(i+d);if(!p)continue;
    candidates.push({e,p:p.side+'|'+p.index,pivot:p.index,delta:i-p.index});near.add(e);
   }
  }
  const record=(e,category,pivot=null)=>{
   const evt=rows[e],i=index.get(evt.time),b=bars[i],entry=bars[i+1].open,side=evt.side==='long'?1:-1;
   let hi=-Infinity,lo=Infinity;for(let j=i+1;j<=i+SPEC.forwardBars;j++){hi=Math.max(hi,bars[j].high);lo=Math.min(lo,bars[j].low);}
   counts[category]++;
   labels.push({eventOrdinal:e,time:evt.time,side:evt.side,tag:evt.tag??null,category,pivotTime:pivot===null?null:bars[pivot].time,offsetBars:pivot===null?null:i-pivot,atr14:atr[i],signalClose:b.close,signalVolume:b.volume,forwardCloseAtr:side*(bars[i+SPEC.forwardBars].close-entry)/atr[i],favorableAtr:Math.max(0,side===1?hi-entry:entry-lo)/atr[i],adverseAtr:Math.max(0,side===1?entry-lo:hi-entry)/atr[i]});
  };
  candidates.sort((a,b)=>Math.abs(a.delta)-Math.abs(b.delta)||a.e-b.e||a.p.localeCompare(b.p));
  for(const c of candidates){if(usedEvents.has(c.e)||usedPivots.has(c.p))continue;usedEvents.add(c.e);usedPivots.add(c.p);record(c.e,c.delta<0?'early':c.delta>0?'late':'onPivot',c.pivot);}
  for(const e of eligible)if(!usedEvents.has(e))record(e,near.has(e)?'redundant':'outsidePivot');
  for(const p of pivots)if(!usedPivots.has(p.side+'|'+p.index)){
   // Pivots near the boundary cannot be matched by the eligible event window.
   // Keep separately censored rather than mislabel as missed.
   if(p.index<warmup+21||p.index>=bars.length-21)continue;
   counts.missed++;labels.push({eventOrdinal:null,time:bars[p.index].time,side:p.side,tag:null,category:'missed',pivotTime:bars[p.index].time,offsetBars:null,atr14:atr[p.index]});
  }
  counts.boundaryPivots=counts.pivots-usedPivots.size-counts.missed;
  need(counts.events===counts.warmupExcluded+counts.edgeExcluded+counts.eligible&&counts.eligible===counts.early+counts.onPivot+counts.late+counts.redundant+counts.outsidePivot&&counts.pivots===counts.early+counts.onPivot+counts.late+counts.missed+counts.boundaryPivots,'SEGMENT_PIVOT_COUNTS');
  labels.sort((a,b)=>a.time-b.time||(a.eventOrdinal??-1)-(b.eventOrdinal??-1)||a.side.localeCompare(b.side));channels[channel]={counts,labels};
 }
 return {protocol:VERSION,spec:{...SPEC,segmentWarmup:warmup,eventEdgeBars:18,pivotMissEdgeBars:21},scope:'RETROSPECTIVE_DESCRIPTIVE_ONLY',noTrainingExport:true,noCrossGap:true,channels};
}
