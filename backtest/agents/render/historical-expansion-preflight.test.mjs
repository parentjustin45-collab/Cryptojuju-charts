import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {buildAdmissionMatrix} from './historical-admission-matrix.mjs';
import {prepareExpansion,runExpansionPreflight,estimateReservation} from './historical-expansion-preflight.mjs';
import {archivedPrecision} from './historical-segmented-missions.mjs';
import {VERSION as INPUT} from './historical-segmented-input.mjs';
import {gzipSync} from 'node:zlib';
const matrix=await buildAdmissionMatrix(),sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
function fixture(exchange='BITUNIX',timeframe='4h',symbol='BTCUSDT'){
 const row=matrix.rows.find(r=>r.exchange===exchange&&r.symbol===symbol&&r.timeframe===timeframe);
 const body={protocol:INPUT,status:'AUDITED_SEGMENT_MANIFEST_VERIFIED',exchange,symbol,timeframe,intervalMs:(row.endMs-row.startMs)/row.targetBars,startMs:row.startMs,endMs:row.endMs,targetBars:row.targetBars,verifiedBars:row.targetBars,excludedBars:0,segments:[{startMs:row.startMs,endMs:row.endMs,bars:row.targetBars,sequenceSha256:'a'.repeat(64)}],gaps:[],auditPlanSha256:matrix.auditPlanSha256,noSyntheticBars:true,noCrossGapReplay:true,noTrading:true,noPromotion:true};
 const m={...body,manifestSha256:sha(body)},calls=[];
 const db={query:async sql=>{calls.push(sql);assert.match(sql,/^SELECT pg_database_size/);return {rows:[{bytes:1150000000}]}}};
 const opts={exchange,symbol,timeframe,env:{CJ_ARCHIVE_DISK_BUDGET_BYTES:'10000000000'},rss:()=>100000000,matrixBuilder:async()=>matrix,manifestBuilder:async(d,o)=>{assert.equal(d,db);assert.deepEqual(o.env,{CJ_HISTORICAL_SEGMENTED_INPUT_ENABLED:'1'});return m;},precisionReader:async(d,j)=>{assert.equal(d,db);assert.equal(j.baselineReportSha256,row.baselineReportSha256);return {priceStep:.01,priceStepSource:'ARCHIVED_BITUNIX_RESEARCH_STEP:'+row.baselineReportSha256}}};
 return {row,m,db,opts,calls};
}
test('BTC 4h expansion reuses manifest and archived precision, selects long detail, stable proposal identity',async()=>{
 const f=fixture(),a=await prepareExpansion(f.db,f.opts),b=await prepareExpansion(f.db,f.opts);
 assert.equal(a.status,'EXPANSION_PROPOSAL_NOT_APPROVED');assert.equal(a.proposal.detailRoute,'LONG_V2');assert.equal(a.proposal.segment.bars,5280);assert.equal(a.proposalSha256,b.proposalSha256);assert.equal(a.proposalSha256,sha(a.proposal));assert.equal(a.proposal.requiresPriorStageReview,true);assert.equal(a.proposal.noExecution,true);assert.equal(a.proposal.nativeHistoricalTickVerified,false);assert.match(a.proposal.expectedParentArchiveId,/^[a-f0-9]{64}$/);assert.equal(f.calls.length,4);
});
test('Binance requires shared research step acknowledgement and distinct source identity',async()=>{
 const f=fixture('BINANCE_UM','15m');await assert.rejects(prepareExpansion(f.db,f.opts),/CONSENT_REQUIRED/);assert.equal(f.calls.length,0);
 const a=await prepareExpansion(f.db,{...f.opts,allowSharedResearchStep:true});
 assert.equal(a.proposal.segment.bars,175296);assert.match(a.proposal.priceStepSource,/SHARED_BITUNIX_RESEARCH_STEP_NOT_NATIVE_TICK/);assert.equal(a.proposal.nativeHistoricalTickVerified,false);
});
test('incomplete audit, changed scope, unproven precision, memory, storage and Daily remain blocked',async()=>{
 const f=fixture(),never=async()=>assert.fail('unexpected precision read');
 const p=await prepareExpansion(f.db,{...f.opts,manifestBuilder:async()=>({status:'SEGMENT_AWAITING_COMPLETE_AUDIT'}),precisionReader:never});assert.equal(p.status,'SEGMENT_AWAITING_COMPLETE_AUDIT');
 await assert.rejects(prepareExpansion(f.db,{...f.opts,manifestBuilder:async()=>({...f.m,targetBars:1}),precisionReader:never}),/SEGMENT_STREAM_MANIFEST/);
 await assert.rejects(prepareExpansion(f.db,{...f.opts,precisionReader:async()=>({priceStep:.01,priceStepSource:'UNVERIFIED'})}),/PRECISION_PROOF/);
 await assert.rejects(prepareExpansion(f.db,{...f.opts,rss:()=>220*1048576}),/EXPANSION_MEMORY/);
 const blocked=await prepareExpansion(f.db,{...f.opts,env:{CJ_ARCHIVE_DISK_BUDGET_BYTES:'1600000000'},precisionReader:never});assert.equal(blocked.code,'EXPANSION_STORAGE');
 const near={query:async()=>({rows:[{bytes:6999999999}]})};const r=await prepareExpansion(near,{...f.opts,manifestBuilder:async()=>f.m,precisionReader:never});assert.equal(r.code,'EXPANSION_STORAGE_RESERVATION');
 await assert.rejects(prepareExpansion(f.db,{...f.opts,timeframe:'1d'}),/EXPANSION_SCOPE/);
 assert.ok(estimateReservation(200000).planningReserveBytes>estimateReservation(200000).gzipScenarioBytes);
});
test('archived precision rejects a report that does not match published baseline',async()=>{
 const f=fixture(),raw=Buffer.from(JSON.stringify({priceStep:.01,sourceSequenceSha256:f.row.baselineSourceSequenceSha256}));
 const db={query:async()=>({rowCount:1,rows:[{report_gzip:gzipSync(raw),raw_bytes:raw.length,sha:createHash('sha256').update(raw).digest('hex'),source_sha:f.row.baselineSourceSequenceSha256}]})};
 await assert.rejects(archivedPrecision(db,{symbol:f.row.symbol,timeframe:f.row.timeframe,baselineReportSha256:f.row.baselineReportSha256}),/MISSION_PRECISION_SHA/);
});
test('CLI wrapper uses one read-only transaction, isolated env and guaranteed rollback',async()=>{
 const calls=[],client={query:async s=>{calls.push(s);return {rows:[]}},release:x=>assert.equal(x,true)};let ended=0;
 class Pool{constructor(o){assert.equal(o.max,1)}async connect(){return client}async end(){ended++}}
 const r=await runExpansionPreflight({exchange:'BITUNIX',symbol:'BTCUSDT',timeframe:'4h',env:{DATABASE_URL:'postgres://fixture',CJ_ARCHIVE_DISK_BUDGET_BYTES:'10000000000',CJ_SEGMENT_STREAM_MISSIONS_ENABLED:'1'},Pool,rss:()=>0,prepare:async(d,o)=>{assert.equal(d,client);assert.deepEqual(o.env,{CJ_ARCHIVE_DISK_BUDGET_BYTES:'10000000000'});return {status:'EXPANSION_PROPOSAL_NOT_APPROVED'}}});
 assert.equal(r.readOnly,true);assert.match(calls[0],/^BEGIN .* READ ONLY$/);assert.equal(calls.at(-1),'ROLLBACK');assert.equal(ended,1);
});
