import {CANDIDATES,planCandidate,EXPANSION_LISTING_MS} from './level6-expansion-plan.mjs';
import {expansionWindows} from './level6-expansion-worker.mjs';
import {fetchHourlyVerifiedWindow,summarizeHourlyFailure} from '../hourly-bitunix-recovery.mjs';
import {fetchBitunixDataPilot} from '../bitunix-data-pilot.mjs';
import {validateHistoricalSource} from './historical-library.mjs';
import {makeBitunixFetchPage} from '../../bitunix-adapter.mjs';
import assert from 'node:assert/strict';
const plan={admissionReady:true,closedLoop:true,projection:{withinGuard:true},expectedNewBars:638750,candidates:CANDIDATES.map(symbol=>planCandidate({symbol,status:'METADATA_VALID',launchMs:EXPANSION_LISTING_MS,quotePrecision:4,priceStep:.0001}))};
const jobs=expansionWindows(plan),j=jobs[395];
assert.equal(j.symbol,'DOGEUSDT');assert.equal(j.timeframe,'30m');assert.equal(j.bars,480);
const fetchPage=makeBitunixFetchPage({fetchImpl:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(12000),cache:'no-store',credentials:'omit'})});
const read=async(job,allowAnchorChain=false,pageBars=150)=>fetchHourlyVerifiedWindow({symbol:job.symbol,timeframe:job.timeframe,closedBars:job.bars,nowMs:Date.now(),historicalEndExclusiveMs:job.endMs,fetchPage,retries:1},{fetchWindow:opts=>fetchBitunixDataPilot({...opts,expansionOnly:true,pageBars}),allowAnchorChain});
console.log('CJ_DOGE_DIAG_SCOPE '+JSON.stringify({...j,startUTC:new Date(j.startMs).toISOString(),endUTC:new Date(j.endMs).toISOString(),inferredFrom:'2026-11-30T01:39:32Z queue count, previous 395 verified, first failed'}));
for(const [idx,sha] of [[394,'e734fd88888aae37e6c76b568896304b21fb74cfa0d5a76e6fcbd138eff47e82'],[396,'b0599b6b1e72cc40a398b6e8e9f67ea185baf76d8950778e597b8e0d825b7a52']]){
 const z=await read(jobs[idx]),match=z.readback.status==='STABLE_TWO_READS'&&z.first.provenance.rawSha256===sha;
 console.log('CJ_DOGE_DIAG_NEIGHBOR '+JSON.stringify({priority:idx,match,status:z.readback.status,expectedSha:sha,observedSha:z.first?.provenance?.rawSha256??null}));assert.ok(match,'NEIGHBOR_PROOF_MISMATCH');
}
let success=false;
for(const [anchor,pageBars] of [[false,150],[true,150],[true,100],[true,50]]){
 const z=await read(j,anchor,pageBars),f=z.first;
 const result={status:z.readback.status,anchorChain:anchor,pageBars,anchorBars:z.anchorBars,quality:f?.quality??null,issues:f?.normalizationIssues??[],requests:f?.requests?.map(r=>({startTime:r.startTime,endTime:r.endTime,limit:r.limit,received:r.received,error:r.error})),failure:summarizeHourlyFailure(f,z.readback),rawSha:f?.provenance?.rawSha256??null};
 if(z.readback.status==='STABLE_TWO_READS'){const v=validateHistoricalSource(f,z.readback,{expansionOnly:true});assert.equal(v.rows.length,j.bars);assert.equal(v.startMs,j.startMs);assert.equal(v.endMs,j.endMs);success=true;}
 console.log('CJ_DOGE_DIAG_RESULT '+JSON.stringify(result));if(success)break;
}
console.log('CJ_DOGE_DIAG_SUMMARY '+JSON.stringify({success,windowId:j.id,productionWrites:false,noRetryReset:true,noSyntheticBars:true}));
