/* Exact compact counts for the existing segmented pivot contract.
 * Same ATR and pivot geometry; preserve global greedy match ordering:
 * absolute distance, event ordinal, lexical pivot key. No artificial gaps.
 * Up to two original events per channel per candle (including dual Frank pivots).
 * Not a label/feature archive. Bounded typed arrays, no full OHLC history. */
import {nextAtr14,findPivots,SPEC,CHANNELS} from './state-pivot-observer.mjs';
import {VERSION as PIVOTS} from './historical-segmented-pivots.mjs';
export const VERSION='CJ_SEGMENT_PIVOT_COMPACT_V1',MAX_BARS=200000;
const need=(v,m)=>{if(!v)throw Error(m)};
const sign=s=>s==='long'?1:s==='short'?2:0;
export function createCompactPivotObserver({bars,warmup=480,intervalMs}){
 need(Number.isSafeInteger(bars)&&bars<=MAX_BARS&&bars>warmup+30&&Number.isSafeInteger(warmup)&&warmup>=240&&Number.isSafeInteger(intervalMs)&&intervalMs>0,'COMPACT_PIVOT_SCOPE');
 const pivots=new Uint8Array(bars),eventSides=Object.fromEntries(CHANNELS.map(ch=>[ch,new Uint8Array(2*bars)]));
 const counts=Object.fromEntries(CHANNELS.map(ch=>[ch,{events:0,warmupExcluded:0,edgeExcluded:0,eligible:0,early:0,onPivot:0,late:0,redundant:0,outsidePivot:0,pivots:0,missed:0}]));
 let i=0,avg=0,previous=null,pivotCount=0,sealed=false;const window=[],atr=[];
 function consume(b,events){
  need(!sealed&&i<bars&&Number.isSafeInteger(b.time)&&(!previous||b.time===previous.time+intervalMs),'COMPACT_PIVOT_ORDER');
  avg=nextAtr14(avg,b,previous?.close??b.close,i);
  window.push(b);atr.push(i>=13?avg:null);if(window.length>31){window.shift();atr.shift();}
  if(window.length===31){
   const center=i-15;
   if(center>=warmup+15&&center<bars-15){
    for(const p of findPivots(window,atr,0,31)){need(p.index===15,'COMPACT_PIVOT_GEOMETRY');pivots[center]|=sign(p.side);pivotCount++;}
   }
  }
  for(const ch of CHANNELS){
   const e=events[ch];need(Array.isArray(e)&&e.length<=2,'COMPACT_PIVOT_EVENT_CARDINALITY');
   for(const [j,evt] of e.entries()){
    const s=sign(evt.side);need(evt.time===b.time&&s,'COMPACT_PIVOT_EVENT');
    const z=counts[ch];z.events++;
    if(i<warmup)z.warmupExcluded++;
    else if(i<warmup+18||i>=bars-18||!(avg>0))z.edgeExcluded++;
    else{z.eligible++;eventSides[ch][2*i+j]=s;}
   }
  }
  previous={time:b.time,close:b.close};i++;
 }
 function finish({onLabel=null}={}){
  need(onLabel===null||typeof onLabel==='function','COMPACT_PIVOT_LABEL_CALLBACK');
  need(!sealed&&i===bars,'COMPACT_PIVOT_INCOMPLETE');sealed=true;
  const used=new Uint8Array(bars),matched=new Uint8Array(2*bars),channels={};
  for(const ch of CHANNELS){
   used.fill(0);matched.fill(0);const es=eventSides[ch],z=counts[ch];z.pivots=pivotCount;
   let matches=0;
   // All candidates at smaller distance must be consumed before larger
   // distances, even when they occurred much later in the segment.
   for(let d=0;d<=SPEC.matchBars;d++)for(let k=2*(warmup+18);k<2*(bars-18);k++){
    const s=es[k];if(!s||matched[k])continue;
    const e=Math.floor(k/2);let a=e-d,b=e+d;
    // At equal distance, event ordinal is fixed; lexical pivot key breaks ties.
    if(d&&String(a).localeCompare(String(b))>0)[a,b]=[b,a];
    for(const p of d?[a,b]:[a]){
     if(!(pivots[p]&s)||(used[p]&s))continue;
     used[p]|=s;matched[k]=1;matches++;const category=e<p?'early':e>p?'late':'onPivot';z[category]++;onLabel?.({channel:ch,index:e,slot:k%2,side:s===1?'long':'short',category,pivotIndex:p});break;
    }
   }
   for(let k=2*(warmup+18);k<2*(bars-18);k++)if(es[k]&&!matched[k]){
    const e=Math.floor(k/2);let near=false;for(let d=-SPEC.matchBars;d<=SPEC.matchBars;d++)if(pivots[e+d]&es[k]){near=true;break;}
    const category=near?'redundant':'outsidePivot';z[category]++;onLabel?.({channel:ch,index:e,slot:k%2,side:es[k]===1?'long':'short',category,pivotIndex:null});
   }
   for(let p=warmup+21;p<bars-21;p++){const m=pivots[p]&~used[p];z.missed+=Number(!!(m&1))+Number(!!(m&2));if(onLabel)for(const s of [1,2])if(m&s)onLabel({channel:ch,index:p,slot:null,side:s===1?'long':'short',category:'missed',pivotIndex:p});}
   z.boundaryPivots=z.pivots-matches-z.missed;
   need(z.events===z.warmupExcluded+z.edgeExcluded+z.eligible&&z.eligible===z.early+z.onPivot+z.late+z.redundant+z.outsidePivot&&z.pivots===z.early+z.onPivot+z.late+z.missed+z.boundaryPivots,'COMPACT_PIVOT_COUNTS');
   channels[ch]={...z};
  }
  return {status:'ORIGINAL_PIVOT_COUNTS_VERIFIED',protocol:PIVOTS,implementation:VERSION,spec:{...SPEC,segmentWarmup:warmup,eventEdgeBars:18,pivotMissEdgeBars:21},channels,storage:{typedArrayBytes:bars*(2*CHANNELS.length+4),maxPriceWindow:31},noTrainingExport:true,noCrossGap:true};
 }
 return {consume,finish};
}
