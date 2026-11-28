import test from 'node:test';
import assert from 'node:assert/strict';
import {probeGap,GAPS} from './older-pepe-gap-probe.mjs';
const step=1800000,t=GAPS['30m'];
const row=time=>({time,open:'10',high:'11',low:'9',close:'10',volume:'2'});
const pages=(o)=>Array.from({length:o.limit},(_,i)=>row(o.startTime+i*step));
test('exact timestamp queried in four layouts, twice each; no canonical writes',async()=>{
 const seen=[];const r=await probeGap('30m',{fetchPage:async o=>{seen.push(o);return pages(o)}});
 assert.equal(seen.length,8);assert.equal(seen[0].limit,1);assert.equal(seen[0].startTime,t);assert.equal(r.targetObservations,8);assert.equal(r.classification,'TARGET_RETURNED_REPEATABLE_REQUIRES_FULL_WINDOW_PROOF');assert.equal(r.noCanonicalWrites,true);
});
test('missing target is not invented',async()=>{const r=await probeGap('30m',{fetchPage:async o=>pages(o).filter(x=>x.time!==t)});assert.equal(r.classification,'TARGET_NOT_RETURNED_IN_ANY_LAYOUT');assert.equal(r.targetObservations,0);});
test('revision in next candle is a conflict even when target returns',async()=>{let n=0;const r=await probeGap('30m',{fetchPage:async o=>{n++;return pages(o).map(x=>x.time===t+step&&n%2?{...x,volume:'3'}:x)}});assert.equal(r.classification,'CONFLICTING_OR_INVALID_SOURCE');});
test('transport failures do not establish absence',async()=>{const r=await probeGap('30m',{fetchPage:async()=>{throw Error('HTTP 503')}});assert.equal(r.classification,'TARGET_NOT_RETURNED_WITH_REQUEST_ERRORS');await assert.rejects(probeGap('1h'),/PEPE_GAP_SCOPE/);});
