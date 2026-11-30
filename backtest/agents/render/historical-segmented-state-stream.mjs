/* Two verified passes, same global compact matching, no simulations.
 * Bounded typed label arrays plus a 3-bar feature window and 12-bar outcomes.
 * Page sinks are provisional until both source hashes and counts pass. */
import {createStreamingReplay,CHANNELS} from './streaming-originals.mjs';
import {stateFeatures} from './streaming-state-features.mjs';
import {createCompactPivotObserver,MAX_BARS} from './historical-segmented-pivot-compact.mjs';
import {nextAtr14,SPEC} from './state-pivot-observer.mjs';
import {streamVerifiedPeriod} from './streaming-period.mjs';
import {verifyStreamManifest} from './historical-segmented-stream.mjs';
import {PROTOCOL} from './prospective-validation.mjs';
import {heldAnomalies} from './historical-anomaly-registry.mjs';
export const VERSION='CJ_STREAM_STATE_DETAIL_V2',PAGE_ROWS=128;
const need=(v,m)=>{if(!v)throw Error(m)};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export async function streamStateDetailPages(db,m,parent,{pageSize=500,onPage,guard=()=>need(process.memoryUsage().rss<240*1048576,'STREAM_DETAIL_MEMORY')}={}){
 verifyStreamManifest(m);
 const s=m.segments[parent.segmentIndex],warmup=PROTOCOL.warmupBars;
 need(s&&s.bars<=MAX_BARS&&s.bars>warmup+30&&parent.manifestSha256===m.manifestSha256&&same(parent.segment,s)&&parent.noTrainingExport===true&&parent.scope==='FROZEN_RETROSPECTIVE_DESCRIPTIVE_ONLY'&&parent.pivotDiagnostics?.status==='ORIGINAL_PIVOT_COUNTS_VERIFIED','STREAM_DETAIL_SCOPE');
 need(typeof onPage==='function'&&Number.isInteger(pageSize)&&pageSize>=100&&pageSize<=500,'STREAM_DETAIL_PAGE');
 const exchange=m.exchange==='BITUNIX'?'Bitunix':'Binance',params={exchange,symbol:m.symbol,timeframe:m.timeframe,startMs:s.startMs,endMs:s.endMs,priceStep:parent.priceStep,pageSize};
 const holds=()=>heldAnomalies(db,{exchange:m.exchange,symbol:m.symbol,timeframe:m.timeframe,startMs:s.startMs,endMs:s.endMs});
 const verify=r=>need(r.bars===s.bars&&r.sequenceSha256===s.sequenceSha256&&CHANNELS.every(ch=>r.counts[ch]===parent.counts[ch+'|original']&&r.eventSha256[ch]===parent.eventSha256[ch+'|original']),'STREAM_DETAIL_SOURCE_PARITY');
 guard();need(!(await holds()).length,'STREAM_DETAIL_NEW_HOLD');
 const observer=createCompactPivotObserver({bars:s.bars,warmup,intervalMs:m.intervalMs});
 const assignments=Object.fromEntries(CHANNELS.map(ch=>[ch,new Uint8Array(s.bars*2)])),missed=Object.fromEntries(CHANNELS.map(ch=>[ch,new Uint8Array(s.bars)]));
 const first=await streamVerifiedPeriod(db,{...params,onRow:(x,b)=>observer.consume(b,x.events),onPage:guard});verify(first);guard();
 const counts=observer.finish({onLabel:l=>{
  if(l.category==='missed')missed[l.channel][l.index]|=l.side==='long'?1:2;
  else{const code=l.category==='redundant'?8:l.category==='outsidePivot'?9:l.pivotIndex-l.index+4;need(code>=1&&code<=9,'STREAM_DETAIL_LABEL');assignments[l.channel][2*l.index+l.slot]=code;}
 }}).channels;
 need(CHANNELS.every(ch=>same(counts[ch],parent.pivotDiagnostics.channels[ch])),'STREAM_DETAIL_PIVOT_PARITY');
 const buffers=Object.fromEntries(CHANNELS.map(ch=>[ch,[]])),pages=Object.fromEntries(CHANNELS.map(ch=>[ch,0])),labels=Object.fromEntries(CHANNELS.map(ch=>[ch,0])),ord=Object.fromEntries(CHANNELS.map(ch=>[ch,0]));
 let i=0,avg=0,prev=null;const window=[],pending=[];
 const emit=(ch,l)=>{buffers[ch].push(l);labels[ch]++;};
 const flush=async(final=false)=>{guard();for(const ch of CHANNELS)while(buffers[ch].length>=PAGE_ROWS||(final&&buffers[ch].length)){const rows=buffers[ch].splice(0,PAGE_ROWS);await onPage({channel:ch,page:pages[ch]++,labels:rows});guard();}};
 const second=await streamVerifiedPeriod(db,{...params,replayFactory:o=>createStreamingReplay({...o,includeState:true}),onRow:(x,b)=>{
  avg=nextAtr14(avg,b,prev??b.close,i);prev=b.close;
  window.push({b,x});if(window.length>3)window.shift();
  for(const batch of pending)for(const item of batch.items)if(item.event){
   if(i===batch.index+1)item.entry=b.open;
   item.hi=Math.max(item.hi,b.high);item.lo=Math.min(item.lo,b.low);
  }
  while(pending.length&&pending[0].index+SPEC.forwardBars===i){
   const batch=pending.shift();
   for(const item of batch.items){const l=item.label;if(item.event){const sign=l.side==='long'?1:-1,entry=item.entry,a=l.atr14;Object.assign(l,{forwardCloseAtr:sign*(b.close-entry)/a,favorableAtr:Math.max(0,sign===1?item.hi-entry:entry-item.lo)/a,adverseAtr:Math.max(0,sign===1?entry-item.lo:item.hi-entry)/a});}
    emit(item.ch,{...l,snapshots:item.snapshots});
   }
  }
  const items=[];
  const snapshots=(ch,side)=>{need(window.length===3,'STREAM_DETAIL_SNAPSHOT_CONTEXT');return window.map(({b,x},j)=>({offset:j-2,time:b.time,values:stateFeatures(b,x,ch,side==='long'?1:-1)}));};
  for(const ch of CHANNELS){
   for(const mask of [1,2])if(missed[ch][i]&mask){const side=mask===1?'long':'short';items.push({ch,event:false,label:{eventOrdinal:null,time:b.time,side,tag:null,category:'missed',pivotTime:b.time,offsetBars:null,atr14:avg},snapshots:snapshots(ch,side)});}
   for(const [slot,e] of x.events[ch].entries()){
    const eventOrdinal=ord[ch]++,code=assignments[ch][2*i+slot];if(!code)continue;
    const delta=code<=7?code-4:null,category=code===8?'redundant':code===9?'outsidePivot':delta>0?'early':delta<0?'late':'onPivot';
    items.push({ch,event:true,label:{eventOrdinal,time:e.time,side:e.side,tag:e.tag??null,category,pivotTime:delta===null?null:b.time+delta*m.intervalMs,offsetBars:delta===null?null:delta===0?0:-delta,atr14:avg,signalClose:b.close,signalVolume:b.volume},snapshots:snapshots(ch,e.side),hi:-Infinity,lo:Infinity});
   }
  }
  if(items.length)pending.push({index:i,items});i++;
 },onPage:()=>flush()});
 verify(second);need(!pending.length&&i===s.bars&&CHANNELS.every(ch=>ord[ch]===first.counts[ch]&&labels[ch]===counts[ch].eligible+counts[ch].missed),'STREAM_DETAIL_FINAL_COUNTS');
 await flush(true);need(!(await holds()).length,'STREAM_DETAIL_NEW_HOLD');guard();
 return {protocol:VERSION,parentReportSha256:parent.reportSha256,sequenceSha256:s.sequenceSha256,counts:labels,pages,noTrainingExport:true,noTrading:true};
}
