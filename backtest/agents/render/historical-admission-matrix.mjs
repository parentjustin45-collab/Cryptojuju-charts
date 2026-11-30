/* Offline admission inventory, NOT a mission plan or scheduler.
 * Reuses frozen audit inventory and existing replay limits.
 * No DB reads/writes, no paid calls, no activation. */
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {auditPlan} from './historical-integrity-audit.mjs';
import {marketPlan} from './historical-segmented-input.mjs';
import {FIVE_CRYPTO_SYMBOLS,FIVE_TIMEFRAMES} from './five-by-five.mjs';
import {MAX_BARS as LONG_LIMIT} from './historical-segmented-pivot-compact.mjs';
import {MAX_BARS as SHORT_LIMIT} from './historical-segmented-state-archive.mjs';
import {PROTOCOL} from './prospective-validation.mjs';
export const VERSION='CJ_HISTORICAL_ADMISSION_MATRIX_V1';
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),need=(v,m)=>{if(!v)throw Error(m)};
const TF_ORDER=['1d','4h','1h','30m','15m'];
const EXCHANGES=['BITUNIX','BINANCE_UM'];
export function detailRoute(bars){
 need(Number.isSafeInteger(bars)&&bars>0,'ADMISSION_BARS');
 return bars<=PROTOCOL.warmupBars+30?'INSUFFICIENT_CONTEXT':bars<=SHORT_LIMIT?'SHORT_V1':bars<=LONG_LIMIT?'LONG_V2':'EXCEEDS_TESTED_CAPACITY';
}
export async function buildAdmissionMatrix(){
 const plan=auditPlan(),auditPlanSha256=sha(plan);
 const published=JSON.parse((await readFile(new URL('../../HISTORICAL_LIBRARY_FINAL_AUDIT_2026-11-27.md',import.meta.url),'utf8')).split('\x60\x60\x60json\n')[1].split('\n\x60\x60\x60')[0]);
 need(published.status==='PASS'&&published.pairs.length===25,'ADMISSION_BASELINE_SCOPE');
 const baseline=new Map(published.pairs.map(p=>[p.symbol+'|'+p.timeframe,p]));
 need(baseline.size===25&&published.pairs.every(p=>hex(p.reportSha256)&&hex(p.sourceSequenceSha256)),'ADMISSION_BASELINE_PROOF');
 const rows=[];
 for(const exchange of EXCHANGES)for(const symbol of FIVE_CRYPTO_SYMBOLS)for(const timeframe of TF_ORDER){
  const p=baseline.get(symbol+'|'+timeframe);need(p,'ADMISSION_BASELINE_MISSING');
  const m=marketPlan(exchange,symbol,timeframe,plan);
  const stage=exchange==='BINANCE_UM'?4:symbol!=='BTCUSDT'?3:timeframe==='1d'?1:2;
  const route=detailRoute(m.targetBars);
  // A measured synthetic compression ratio is a scenario, not an upper bound.
  const estimateGzipBytes=Math.ceil(m.targetBars*24716657/200000);
  rows.push({exchange,symbol,timeframe,stage,startMs:m.startMs,endMs:m.endMs,targetBars:m.targetBars,auditUnits:m.units.length,maximumContinuousDetailRoute:route,estimateGzipBytes,baselineReportSha256:p.reportSha256,baselineSourceSequenceSha256:p.sourceSequenceSha256,precisionPolicy:exchange==='BITUNIX'?'ARCHIVED_BITUNIX_RESEARCH_STEP_REQUIRES_DB_READBACK':'SHARED_BITUNIX_RESEARCH_STEP_COMPARISON_ONLY_REQUIRES_EXPLICIT_APPROVAL_NOT_NATIVE_TICK',nativeHistoricalTickVerified:false,eligibleForCurrentPilot:stage===1&&route==='SHORT_V1',admission:'NOT_APPROVED_REQUIRES_VERIFIED_MANIFEST'});
 }
 need(rows.length===2*FIVE_CRYPTO_SYMBOLS.length*FIVE_TIMEFRAMES.length&&rows.reduce((n,r)=>n+r.auditUnits,0)===plan.length&&rows.reduce((n,r)=>n+r.targetBars,0)===plan.reduce((n,u)=>n+u.bars,0),'ADMISSION_COVERAGE');
 rows.sort((a,b)=>a.stage-b.stage||FIVE_CRYPTO_SYMBOLS.indexOf(a.symbol)-FIVE_CRYPTO_SYMBOLS.indexOf(b.symbol)||TF_ORDER.indexOf(a.timeframe)-TF_ORDER.indexOf(b.timeframe));
 const body={protocol:VERSION,auditPlanSha256,auditUnits:plan.length,targetBars:rows.reduce((n,r)=>n+r.targetBars,0),rows,limits:{minBars:PROTOCOL.warmupBars+31,shortMax:SHORT_LIMIT,longMax:LONG_LIMIT},estimatePolicy:'SYNTHETIC_GZIP_SCENARIO_ONLY_EXCLUDES_SQL_WAL_PARENT_AND_GAPS',noExecution:true,noTrainingExport:true,noTrading:true,noPromotion:true,paidCalls:0};
 return {...body,matrixSha256:sha(body)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(await buildAdmissionMatrix()));
