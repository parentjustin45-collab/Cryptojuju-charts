/* Frozen-candidate validation. No tuning, selection or feedback into researchers.
 * Historical holdout is not pristine: original descriptive reports already exist.
 * Older evaluation is out-of-training but backward in time, not prospective. */
import {createHash} from 'node:crypto';
import {generate,RULES} from './autonomous-rule-candidates.mjs';
import {buildConfluences} from './level6-confluence.mjs';
import {atr14,findPivots,CHANNELS} from './state-pivot-observer.mjs';
import {scoreFold} from './historical-single-change-experiments.mjs';
export const VERSION='CJ_L6_FROZEN_VALIDATION_V1';
export const POLICY=Object.freeze({costBps:20,minimumEligible:30,minCoverageRetention:.5,minimumFavorableFolds:2,folds:3,regimeLookback:20,regimeThresholdPct:2,noRetuning:true});
export const sha=x=>createHash('sha256').update(x).digest('hex');
const need=(v,m)=>{if(!v)throw Error(m)};
export function freezeSpec(spec){
 need(spec&&['confluence','indicator'].includes(spec.kind)&&/^[a-f0-9]{64}$/.test(spec.trainingSha??'')&&/^[a-f0-9]{64}$/.test(spec.sourceSha??''),'FREEZE_PROVENANCE');
 need(['historical_holdout','older_reserved','binance_transfer'].includes(spec.dataset)&&['1d','4h'].includes(spec.timeframe)&&Number.isFinite(spec.priceStep)&&spec.priceStep>0,'FREEZE_SCOPE');
 if(spec.kind==='confluence')need(spec.candidate==='quorum3'&&spec.baseline==='union','FREEZE_CONFLUENCE');
 else need(CHANNELS.includes(spec.channel)&&spec.threshold===RULES[spec.channel].anchor,'FREEZE_INDICATOR');
 return {id:sha(JSON.stringify([VERSION,spec,POLICY])),spec,policy:POLICY};
}
function streams(bars,spec){
 if(spec.kind==='indicator')return {baseline:generate(spec.channel,bars,spec.priceStep,false).signals,candidate:generate(spec.channel,bars,spec.priceStep,true,spec.threshold).signals};
 const e=Object.fromEntries(CHANNELS.map(ch=>[ch,generate(ch,bars,spec.priceStep,false).signals]));
 const z=buildConfluences(bars,e);
 return {baseline:z.union,candidate:z.quorum3};
}
function pooled(rows){
 const a={events:0,eligible:0,matched:0,pivots:0,missed:0,samples:0,sumGrossBps:0,positive20:0};
 for(const r of rows)for(const x of Object.values(r)){for(const k of Object.keys(a))if(k!=='matched')a[k]+=x[k];a.matched+=x.early+x.on+x.late;}
 return {...a,precision:a.eligible?a.matched/a.eligible:null,coverage:a.pivots?a.matched/a.pivots:null,meanNet20Bps:a.samples?a.sumGrossBps/a.samples-20:null};
}
export function decision(base,candidate,foldWins){
 if(base.eligible<POLICY.minimumEligible||candidate.eligible<POLICY.minimumEligible)return 'INSUFFICIENT_SAMPLE';
 if(candidate.precision>=base.precision&&candidate.matched>=base.matched*POLICY.minCoverageRetention&&candidate.meanNet20Bps>0&&candidate.meanNet20Bps>=base.meanNet20Bps&&foldWins>=POLICY.minimumFavorableFolds)return 'REVIEW_ONLY_REQUIRES_FRESH_PROSPECTIVE';
 return 'REJECT_FROZEN_CANDIDATE_ON_THIS_DATASET';
}
export function regimeAt(bars,i){
 if(i<POLICY.regimeLookback)return 'warmup';
 const pct=100*(bars[i].close/bars[i-POLICY.regimeLookback].close-1);
 return pct>=POLICY.regimeThresholdPct?'bull':pct<=-POLICY.regimeThresholdPct?'bear':'sideways';
}
export function evaluateFrozen(bars,start,end,frozen){
 need(freezeSpec(frozen.spec).id===frozen.id&&Number.isInteger(start)&&Number.isInteger(end)&&start>=0&&end===bars.length&&end-start>=150&&end<=14000,'VALIDATION_BOUNDARY');
 const spec=frozen.spec,all=streams(bars,spec),cuts=[start,start+Math.floor((end-start)/3),start+Math.floor((end-start)*2/3),end];
 for(const cut of cuts.slice(1,3)){
  const p=streams(bars.slice(0,cut),spec);
  for(const k of ['baseline','candidate'])need(JSON.stringify(p[k])===JSON.stringify(all[k].filter(e=>e.time<=bars[cut-1].time)),'VALIDATION_PREFIX_'+k);
 }
 const atr=atr14(bars),pos=new Map(bars.map((b,i)=>[b.time,i])),folds=[];
 const regimes=Object.fromEntries(['baseline','candidate'].map(k=>[k,Object.fromEntries(['bull','bear','sideways','warmup'].map(r=>[r,{samples:0,sumGrossBps:0,positive20:0}]))]));
 for(let f=0;f<3;f++){
  const lo=cuts[f],hi=cuts[f+1],pivots=findPivots(bars,atr,lo,hi);
  const systems=Object.fromEntries(Object.entries(all).map(([k,signals])=>[k,scoreFold(bars,atr,pos,pivots,{signals},lo,hi)]));
  for(const [k,signals] of Object.entries(all))for(const e of signals){
   const i=pos.get(e.time);if(i<Math.max(lo+12,14)||i>=hi-12||!(atr[i]>0))continue;
   const r=regimes[k][regimeAt(bars,i)],gross=10000*(e.side==='long'?1:-1)*(bars[i+12].close-bars[i+1].open)/bars[i+1].open;
   r.samples++;r.sumGrossBps+=gross;r.positive20+=Number(gross>20);
  }
  folds.push({fold:f+1,startTime:bars[lo].time,endTime:bars[hi-1].time,systems});
 }
 const baseline=pooled(folds.map(f=>f.systems.baseline)),candidate=pooled(folds.map(f=>f.systems.candidate));
 const foldWins=folds.filter(f=>{const a=pooled([f.systems.baseline]),b=pooled([f.systems.candidate]);return a.samples>0&&b.samples>0&&b.meanNet20Bps>=a.meanNet20Bps;}).length;
 for(const [k,group] of Object.entries(regimes)){need(Object.values(group).reduce((n,x)=>n+x.samples,0)===(k==='baseline'?baseline:candidate).samples,'VALIDATION_REGIME_PARITY');for(const r of Object.values(group))r.meanNet20Bps=r.samples?r.sumGrossBps/r.samples-20:null;}
 return {freezeId:frozen.id,baseline,candidate,foldWins,folds,regimes,decision:decision(baseline,candidate,foldWins),evaluationBars:end-start,warmupBars:start,prefixChecks:2,validationStart:bars[start].time,validationEnd:bars[end-1].time,independentProspective:false,noRetuning:true,noTrainingFeedback:true,noPromotion:true,noTrading:true,paidCalls:0};
}
