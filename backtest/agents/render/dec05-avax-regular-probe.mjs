import assert from 'node:assert/strict';
import {CANDIDATES,planCandidate,EXPANSION_LISTING_MS} from './level6-expansion-plan.mjs';
import {expansionWindows,olderExpansionWindows} from './level6-expansion-worker.mjs';
import {fetchBitunixDataPilot} from '../bitunix-data-pilot.mjs';
import {fetchHourlyVerifiedWindow,summarizeHourlyFailure} from '../hourly-bitunix-recovery.mjs';
import {makeBitunixFetchPage} from '../../bitunix-adapter.mjs';
const plan={admissionReady:true,closedLoop:true,projection:{withinGuard:true},expectedNewBars:638750,candidates:CANDIDATES.map(symbol=>planCandidate({symbol,status:'METADATA_VALID',launchMs:EXPANSION_LISTING_MS,quotePrecision:4,priceStep:.0001}))};
const selections=[{older:false,id:'c7b18ce8d25153cb2f73f33283a8355bc93f9df8be91d03816653582f8d8ed2f',symbol:'AVAXUSDT',timeframe:'15m'}];
for(const s of selections){
 const jobs=s.older?olderExpansionWindows(plan):expansionWindows(plan),j=jobs.find(x=>x.id===s.id);
 assert.equal(j.symbol,s.symbol);assert.equal(j.timeframe,s.timeframe);assert.equal(j.bars,480);assert.equal(j.startMs,1750982400000);assert.equal(j.endMs,1751414400000);
 const fetchPage=makeBitunixFetchPage({fetchImpl:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(12000),cache:'no-store',credentials:'omit'})});
 const opts={symbol:j.symbol,timeframe:j.timeframe,closedBars:j.bars,nowMs:Date.now(),historicalEndExclusiveMs:j.endMs,fetchPage,retries:1};
 const fetchWindow=o=>fetchBitunixDataPilot({...o,expansionOnly:true,olderExpansionOnly:s.older});
 for(const chain of [false,true]){
 const z=await fetchHourlyVerifiedWindow(opts,{fetchWindow,allowAnchorChain:chain});
 console.log('CJ_BITUNIX_TARGET_PROBE '+JSON.stringify({j,older:s.older,chain,status:z.readback.status,anchorBars:z.anchorBars,rawSha:z.first?.provenance?.rawSha256,derivedSha:z.first?.provenance?.derivedSha256,quality:z.first?.quality,details:summarizeHourlyFailure(z.first,z.readback),issues:z.first?.normalizationIssues?.slice(0,8),attempts:z.attempts.map(a=>({anchorBars:a.anchorBars,issues:a.first.normalizationIssues})),noWrites:true}));
 if(z.readback.status==='STABLE_TWO_READS')break;
 }
}