import assert from 'node:assert/strict';
import {CANDIDATES,planCandidate,EXPANSION_LISTING_MS} from './level6-expansion-plan.mjs';
import {expansionWindows,olderExpansionWindows} from './level6-expansion-worker.mjs';
import {fetchBitunixDataPilot} from '../bitunix-data-pilot.mjs';
import {fetchHourlyVerifiedWindow,summarizeHourlyFailure} from '../hourly-bitunix-recovery.mjs';
import {makeBitunixFetchPage} from '../../bitunix-adapter.mjs';
const plan={admissionReady:true,closedLoop:true,projection:{withinGuard:true},expectedNewBars:638750,candidates:CANDIDATES.map(symbol=>planCandidate({symbol,status:'METADATA_VALID',launchMs:EXPANSION_LISTING_MS,quotePrecision:4,priceStep:.0001}))};
const selections=[{older:false,priority:901,symbol:'XRPUSDT',timeframe:'15m'},{older:true,priority:127,symbol:'AVAXUSDT',timeframe:'30m'}];
for(const s of selections){
 const jobs=s.older?olderExpansionWindows(plan):expansionWindows(plan),j=jobs[s.priority];
 assert.equal(j.symbol,s.symbol);assert.equal(j.timeframe,s.timeframe);assert.equal(j.bars,480);
 const fetchPage=makeBitunixFetchPage({fetchImpl:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(12000),cache:'no-store',credentials:'omit'})});
 const opts={symbol:j.symbol,timeframe:j.timeframe,closedBars:j.bars,nowMs:Date.now(),historicalEndExclusiveMs:j.endMs,fetchPage,retries:1};
 const fetchWindow=o=>fetchBitunixDataPilot({...o,expansionOnly:true,olderExpansionOnly:s.older});
 for(const chain of [false,true]){
 const z=await fetchHourlyVerifiedWindow(opts,{fetchWindow,allowAnchorChain:chain});
 console.log('CJ_BITUNIX_TARGET_PROBE '+JSON.stringify({j,older:s.older,chain,status:z.readback.status,anchorBars:z.anchorBars,rawSha:z.first?.provenance?.rawSha256,derivedSha:z.first?.provenance?.derivedSha256,quality:z.first?.quality,details:summarizeHourlyFailure(z.first,z.readback),issues:z.first?.normalizationIssues?.slice(0,8),attempts:z.attempts.map(a=>({anchorBars:a.anchorBars,issues:a.first.normalizationIssues})),noWrites:true}));
 if(z.readback.status==='STABLE_TWO_READS')break;
 }
}