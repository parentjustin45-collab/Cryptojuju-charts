import {calculateCjCipherWaveTrend} from './cj-cipher-wavetrend-v1.mjs';
export const CIPHER_BETA_STEPS=Object.freeze({'15m':900,'30m':1800,'1h':3600,'4h':14400,'1d':86400});
const same=(a,b)=>a&&b&&['time','open','high','low','close'].every(k=>a[k]===b[k]);
export function cipherVerifiedSnapshot(prep,tf,requestedAtMs){
 const step=CIPHER_BETA_STEPS[tf];
 if(!step||!prep?.audited||!['CLEAN_RAW','DERIVED_WITH_RAW_PROVENANCE'].includes(prep.status)||!Number.isFinite(requestedAtMs))return [];
 const cutoff=Math.floor(requestedAtMs/(step*1000))*step;
 return prep.data.filter(b=>b.time<cutoff).map(b=>({...b}));
}
export function cipherChartRows(chart,verified,tf,nowMs){
 const step=CIPHER_BETA_STEPS[tf];
 if(!step||!Array.isArray(chart)||!Array.isArray(verified)||!Number.isFinite(nowMs))throw Error('CIPHER_SCOPE');
 const cutoff=Math.floor(nowMs/(step*1000))*step;
 const evidence=new Map(verified.map(b=>[b.time,b]));
 const closed=chart.filter(b=>b.time<cutoff);
 if(!closed.length)return {rows:[],pending:0};
 let prefix=[];
 for(const bar of closed){
  if(!same(bar,evidence.get(bar.time))||(prefix.length&&bar.time-prefix.at(-1).time!==step))break;
  prefix.push(bar);
 }
 return {rows:prefix.length?calculateCjCipherWaveTrend(prefix):[],pending:closed.length-prefix.length};
}
