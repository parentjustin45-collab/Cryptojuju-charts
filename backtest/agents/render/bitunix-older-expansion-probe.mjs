import {CANDIDATES,normalizeContracts,planCandidate,EXPANSION_LISTING_MS} from './level6-expansion-plan.mjs';import {olderExpansionWindows} from './level6-expansion-worker.mjs';import {fetchHourlyVerifiedWindow} from '../hourly-bitunix-recovery.mjs';import {fetchBitunixDataPilot} from '../bitunix-data-pilot.mjs';import {VERIFIED_INTERVALS} from '../research-batch.mjs';import {validateHistoricalSource} from './historical-library.mjs';
const url='https://fapi.bitunix.com/api/v1/futures/market/trading_pairs?symbols='+CANDIDATES.join(',');
const get=async()=>{const r=await fetch(url,{signal:AbortSignal.timeout(18000)});if(!r.ok)throw Error('METADATA_HTTP');return normalizeContracts(await r.json());};const a=await get(),b=await get();if(JSON.stringify(a)!==JSON.stringify(b)||a.some(c=>c.launchMs!==EXPANSION_LISTING_MS))throw Error('METADATA_CHANGED');
const jobs=olderExpansionWindows({admissionReady:true,closedLoop:true,projection:{withinGuard:true},candidates:a.map(planCandidate)});let passed=0;
for(const symbol of CANDIDATES)for(const timeframe of ['1d','4h','1h','30m','15m']){
 const j=jobs.find(x=>x.symbol===symbol&&x.timeframe===timeframe),step=VERIFIED_INTERVALS[timeframe];
 const z=await fetchHourlyVerifiedWindow({symbol,timeframe,closedBars:4,historicalEndExclusiveMs:j.startMs+4*step,nowMs:Date.now(),retries:0},{fetchWindow:opts=>fetchBitunixDataPilot({...opts,expansionOnly:true,olderExpansionOnly:true})});
 let status='BLOCKED';if(z.readback.status==='STABLE_TWO_READS'){validateHistoricalSource(z.first,z.readback,{expansionOnly:true,olderExpansionOnly:true});status='VERIFIED';passed++;}
 console.log('CJ_BITUNIX_OLDER_PROBE '+JSON.stringify({symbol,timeframe,startMs:j.startMs,status,reason:z.first?.reason??z.readback.reason??null,bars:j.bars,rawSha:z.first?.provenance?.rawSha256??null}));
}
console.log('CJ_BITUNIX_OLDER_PROBE_SUMMARY '+JSON.stringify({passed,total:25,targetBars:jobs.reduce((n,j)=>n+j.bars,0),windows:jobs.length,noWrites:true}));if(passed!==25)process.exitCode=1;
