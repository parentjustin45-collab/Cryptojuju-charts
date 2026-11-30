/* Causal feature adapter for the existing original streaming engine.
 * Same field contract as visitStateFeatures; no new indicator arithmetic.
 * The caller owns retrospective labels and archive policy. */
import {createStreamingReplay} from './streaming-originals.mjs';
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const diff=(a,b)=>finite(a)&&finite(b)?a-b:null;
const signed=(x,s)=>finite(x)?x*s:null;
const ratio=(a,b)=>finite(a)&&finite(b)&&b!==0?a/b:null;
const flag=x=>Number(!!x);
const clean=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,finite(v)?v:null]));
export function stateFeatures(b,x,ch,s){
 if(s!==1&&s!==-1)throw Error('STATE_FEATURE_SIDE');
 const t=x.state,m=x.momentum,c=x.cipher,f=x.frank,v=x.vector,p=x.speed;
 if(!t)throw Error('STATE_FEATURE_TRACE_REQUIRED');
 let out;
 switch(ch){
 case 'vector':out={volumeRatio:t.volumeRatio,spreadRatio:t.spreadRatio,bodyRatio:t.bodyRatio,rangeAtr:t.rangeAtr,closeStrength:s===1?t.bullStrength:t.bearStrength,confirmations:t.common+flag((s===1?t.bullStrength:t.bearStrength)>=.7),alreadySameDirection:flag(t.priorDirection===s),vectorCondition:flag(s===1?v.bullishVector:v.bearishVector)};break;
 case 'momentum':out={rsi:m.rsi,stochRsi:m.stochRsi,momentumRank:m.momentumRank,composite:m.composite,compositeSlope:signed(diff(m.composite,t.priorComposite),s),emaGapPct:signed(ratio(diff(m.emaFast,m.emaSlow),b.close),s),emaAligned:flag(s===1?m.emaFast>m.emaSlow:m.emaFast<m.emaSlow),thresholdCross:flag(s===1?t.mup:t.mdn)};break;
 case 'speed':out={volumePercent:p.volumePercent,speedPercent:p.speedPercent,directionAligned:flag(s*(b.close-b.open)>0),midVolume:flag(p.volumePercent>=150),highVolume:flag(p.volumePercent>=200)};break;
 case 'cipher':{const gap=diff(c.wt1,c.wt2),priorGap=diff(t.priorWt1,t.priorWt2);out={wt1:c.wt1,wt2:c.wt2,waveGap:signed(gap,s),waveGapSlope:signed(diff(gap,priorGap),s),wt1Slope:signed(diff(c.wt1,t.priorWt1),s),cross:flag(s===1?t.cu:t.cd),extremeZone:flag(finite(c.wt1)&&(s===1?c.wt1<=-53:c.wt1>=53))};break;}
 case 'frank_cross':case 'frank_divergence':out={rsi:t.fr,stoch:t.fs,k:f.k,d:f.d,momentum:t.fm,oscillator:f.oscillator,oscSlope:signed(diff(f.oscillator,t.priorOsc),s),histogram:signed(diff(f.oscillator,f.slow),s),emaGapPct:signed(ratio(diff(t.ef,t.es),b.close),s),emaAligned:flag(s*(t.ef-t.es)>0)};break;
 default:throw Error('STATE_FEATURE_CHANNEL');
 }
 return clean(out);
}
export function createStreamingStateFeatures(opts){
 const engine=createStreamingReplay({...opts,includeState:true}),window=[];
 return {consume(b){const x=engine.consume(b);window.push({b,x});if(window.length>3)window.shift();return x.events;},
 snapshots(ch,side){if(window.length!==3)throw Error('STATE_FEATURE_CONTEXT');const s=side==='long'?1:side==='short'?-1:0;return window.map(({b,x},i)=>({offset:i-2,time:b.time,values:stateFeatures(b,x,ch,s)}));},
 finish(){return engine.finish();}};
}
