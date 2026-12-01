import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {SCOPE,PLAN_SHA,makeAdmission,enabled,runApprovedExpansionTick} from './historical-auto-expansion.mjs';
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
test('bounded ordered 19 cases; never BTC or ETH daily; exact approval only',async()=>{
 assert.equal(SCOPE.length,19);assert.deepEqual(SCOPE[0],{exchange:'BITUNIX',symbol:'ETHUSDT',timeframe:'4h'});assert.equal(SCOPE.at(-1).symbol,'1000PEPEUSDT');assert.equal(SCOPE.at(-1).timeframe,'15m');assert.equal(new Set(SCOPE.map(x=>x.symbol+x.timeframe)).size,19);
 assert.equal(enabled({CJ_SEGMENT_AUTO_EXPANSION_ENABLED:'1',CJ_SEGMENT_AUTO_EXPANSION_APPROVED_SHA:PLAN_SHA}),false);
 const no={query(){throw Error('UNEXPECTED_DB')}};assert.equal((await runApprovedExpansionTick(no,new Date('2026-12-01T12:15:00Z'),{env:{}})).status,'AUTO_EXPANSION_DISABLED');assert.equal((await runApprovedExpansionTick(no,new Date('2026-12-01T12:16:00Z'))).status,'AUTO_EXPANSION_NOT_IDLE_SLOT');
});
test('admission binds each segment and excludes short context explicitly; changed identity refused',()=>{
 const pair=SCOPE[0],segments=[{bars:5280},{bars:20},{bars:1000}],m={...pair,status:'AUDITED_SEGMENT_MANIFEST_VERIFIED',manifestSha256:'a'.repeat(64),targetBars:6302,verifiedBars:6300,excludedBars:2,segments};
 const proposals=[0,2].map(i=>{const p={...pair,segmentIndex:i,manifestSha256:m.manifestSha256,detailRoute:i===0?'LONG_V2':'SHORT_V1',segment:segments[i],expectedParentArchiveId:'b'.repeat(64),baselineReportSha256:'c'.repeat(64),noExecution:true,noTrading:true,noTrainingExport:true};return {status:'EXPANSION_PROPOSAL_NOT_APPROVED',proposal:p,proposalSha256:sha(p),storage:{warning:false}}});
 const a=makeAdmission(pair,0,m,proposals);assert.equal(a.jobs.length,2);assert.equal(a.jobs[1].segmentIndex,2);assert.equal(a.insufficient[0].bars,20);assert.equal(a.excludedBars,2);assert.equal(a.jobs[0].detailRoute,'LONG_V2');
 assert.throws(()=>makeAdmission(pair,0,m,[{...proposals[0],proposalSha256:'0'.repeat(64)},proposals[1]]),/PROPOSAL/);
 assert.throws(()=>makeAdmission(SCOPE[1],0,m,proposals),/MANIFEST/);
});
