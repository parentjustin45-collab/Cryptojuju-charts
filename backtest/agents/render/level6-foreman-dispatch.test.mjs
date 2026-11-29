import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {configuration,admit,verifyShadow,summarizeWorker,runApprovedDispatch} from './level6-foreman-dispatch.mjs';
import {recommend} from './level6-foreman.mjs';
import {runAdaptiveResearch,VERSION as ADAPTIVE_VERSION} from './adaptive-research.mjs';
import {simulateAdmission,VERSION,POLICY} from './level6-foreman-dispatch-shadow.mjs';
import {buildForemanPacket,requestBody} from './level6-foreman-ai.mjs';
const now=Date.UTC(2026,10,29,0,28),sha=x=>createHash('sha256').update(x).digest('hex');
const hash='a'.repeat(64),queue=(id,due,priority)=>({id,present:true,enabled:true,total:Math.max(10,due),complete:0,pending:due,retry:0,blocked:0,exhausted:0,expiredRunning:0,due,priority});
function fixture(task='bitunix_expansion'){
 const base={version:'CJ_L6_FOREMAN_SHADOW_V1',sample:{sampleMs:now-10*60000,rssBytes:100000000,instance:'test',cpuUsageMicros:1000000,cpuQuotaCores:.5,counterSource:'cgroup_v2',memoryBytes:100000000,memoryLimitBytes:536870912},pressure:{status:'NORMAL',cpuRatio:.03,memoryRatio:.2},storage:{ratio:.06,warning:false},queues:[queue('bitunix_expansion',1000,65),queue('binance_collection',9,65),queue('older_history',0,80),queue('adaptive_research',2,55),queue('individual_research',10,50)],budget:{dailyReserved:0,dailyLimit:4,monthlyReservedMicros:300000,monthlyBudgetMicros:5000000,availableReservations:4,status:'AVAILABLE'},validation:{completed:8,remaining:0,enabled:true},structured:{due:0,scope:'CORE_TIMEFRAMES_ONLY_OBSERVED',enabled:true},llm:{due:56}};
 const obs={...base,...recommend(base)},report=JSON.stringify(obs),obsRow={report,sha:sha(report)};
 const created=now-9*60000,p=buildForemanPacket(obsRow,[],created),packet=JSON.stringify(p),packet_sha=sha(packet),plan={summary:'Collecte ou recherche prioritaire.',risk:'Respecter les limites.',plan:[{task,reason_code:'READY_WORK',evidence_ids:['Q_'+task],rationale:'Travail prêt.'}]};
 const aiResult={version:p.version,plan,packetSha256:packet_sha,requestSha256:sha(JSON.stringify(requestBody(p))),observationSha256:obsRow.sha,status:'FOREMAN_RECOMMENDATION_ONLY',noDispatch:true,noScheduleChanges:true,noBudgetChanges:true,noPromotion:true,noTrading:true};
 const result=JSON.stringify(aiResult),aiRow={packet,packet_sha,result,result_sha:sha(result),parent_id:p.parentId,created_at:new Date(created)},ai={sha:aiRow.result_sha,plan};
 const shadow={version:VERSION,id:sha(JSON.stringify([VERSION,obsRow.sha,ai.sha])),observationSha256:obsRow.sha,aiReportSha256:ai.sha,policy:POLICY,...simulateAdmission(obs,ai,{rssBytes:100000000,storageWarning:false})},sraw=JSON.stringify(shadow),shadowRow={report:sraw,sha:sha(sraw),created_at:new Date(now-1000)};
 const env={CJ_L6_FOREMAN_DISPATCH_ENABLED:'1',CJ_L6_FOREMAN_APPROVED_AI_SHA:ai.sha,CJ_L6_FOREMAN_AI_ENABLED:'1',CJ_L6_FOREMAN_OBSERVE_ENABLED:'1',CJ_L6_FOREMAN_DISPATCH_SHADOW_ENABLED:'1',CJ_L6_EXPANSION_ENABLED:'1',CJ_BINANCE_ARCHIVES_ENABLED:'1',CJ_ADAPTIVE_RESEARCH_ENABLED:'1'};
 const live={status:'NORMAL',rssBytes:100000000},storage={warning:false};
 return {obs,obsRow,ai,aiRow,shadow,shadowRow,env,live,storage};
}
test('default is locked, approval is exact, dependencies are required',async()=>{
 const db={query(){throw Error('unexpected DB')}};
 assert.equal(configuration({}).status,'DISPATCH_LOCKED');
 assert.equal((await runApprovedDispatch(db,{env:{}})).status,'DISPATCH_LOCKED');
 assert.equal(configuration({CJ_L6_FOREMAN_DISPATCH_ENABLED:'1'}).status,'DISPATCH_EXPLICIT_PLAN_APPROVAL_REQUIRED');
 assert.equal(configuration({CJ_L6_FOREMAN_DISPATCH_ENABLED:'1',CJ_L6_FOREMAN_APPROVED_AI_SHA:hash}).status,'DISPATCH_DEPENDENCY_DISABLED');
 const f=fixture();assert.equal(admit({...f,env:{...f.env,CJ_L6_FOREMAN_APPROVED_AI_SHA:hash}}).status,'DISPATCH_PLAN_NOT_APPROVED');
});
test('only verified AI shadow and current resource guards allow bounded collection',()=>{
 const f=fixture();assert.deepEqual(admit(f),{status:'ADMITTED',task:'bitunix_expansion',bounds:{limit:1,elapsedBudgetMs:45000}});
 assert.equal(admit({...f,shadow:{...f.shadow,mode:'DETERMINISTIC_REHEARSAL_NOT_AI'}}).status,'DISPATCH_AWAITING_AI_SHADOW');
 for(const status of ['UNKNOWN','HIGH','CAUTION'])assert.equal(admit({...f,live:{status,rssBytes:100}}).status,'DISPATCH_RESOURCE_GUARD');
 assert.equal(admit({...f,storage:{warning:true}}).status,'DISPATCH_RESOURCE_GUARD');
 assert.equal(admit({...f,env:{...f.env,CJ_L6_EXPANSION_ENABLED:'0'}}).status,'DISPATCH_WORKER_DISABLED');
 assert.deepEqual(admit(fixture('adaptive_research')),{status:'ADMITTED',task:'adaptive_research',bounds:{dispatchOnly:true,maxCases:1}});
 assert.equal(admit({...fixture('adaptive_research'),env:{...fixture('adaptive_research').env,CJ_ADAPTIVE_RESEARCH_ENABLED:'0'}}).status,'DISPATCH_WORKER_DISABLED');
 assert.equal(admit(fixture('individual_research')).status,'DISPATCH_TASK_NOT_IN_PILOT');
 assert.equal(admit(fixture('binance_collection')).task,'binance_collection');
});
test('shadow replay rejects tampering, stale evidence and mismatched AI',()=>{
 const f=fixture();assert.equal(verifyShadow(f.shadowRow,f.obsRow,f.obs,f.ai,now).selected.task,'bitunix_expansion');
 assert.throws(()=>verifyShadow({...f.shadowRow,sha:hash},f.obsRow,f.obs,f.ai,now),/DISPATCH_SHADOW_SHA/);
 assert.throws(()=>verifyShadow(f.shadowRow,f.obsRow,f.obs,f.ai,now+3600000),/DISPATCH_SHADOW_STALE/);
 const report=JSON.stringify({...f.shadow,selected:{task:'binance_collection',bounds:{maxArchives:1,maxElapsedMs:45000}}});
 assert.throws(()=>verifyShadow({...f.shadowRow,report,sha:sha(report)},f.obsRow,f.obs,f.ai,now),/DISPATCH_SHADOW_REPLAY/);
});
test('worker outcome distinguishes verified, deferred, empty, and failed units',()=>{
 assert.equal(summarizeWorker('bitunix_expansion',{status:'EXPANSION_BATCH_COMPLETE',samples:[{status:'VERIFIED',bars:480,sourceSha256:hash}]}).verifiedUnits,1);
 assert.equal(summarizeWorker('binance_collection',{status:'BINANCE_BATCH_COMPLETE',results:[{status:'FAILED'}]}).status,'WORKER_UNIT_NOT_VERIFIED');
 assert.equal(summarizeWorker('binance_collection',{status:'BINANCE_BATCH_COMPLETE',results:[]}).status,'NO_WORK_CLAIMED');
 assert.equal(summarizeWorker('bitunix_expansion',{status:'PAUSED_MEMORY'}).status,'WORKER_DEFERRED');
 assert.throws(()=>summarizeWorker('bitunix_expansion',{status:'EXPANSION_BATCH_COMPLETE',samples:[{},{}]}),/DISPATCH_WORKER_LIMIT/);
});
test('full mock DB route claims before worker, archives result, and never invokes same plan twice',async()=>{
 const f=fixture();let saved=null,invocations=0;
 const result=rows=>({rowCount:rows.length,rows});
 const db={async query(sql,p=[]){
  if(sql.includes('FROM cj_llm_research_attempts'))return result([f.aiRow]);
  if(sql.includes('FROM cj_l6_foreman_observations'))return result([f.obsRow]);
  if(sql.includes('FROM cj_l6_foreman_dispatch_shadows'))return result([f.shadowRow]);
  if(sql.includes('pg_database_size'))return result([{bytes:500000000}]);
  if(sql.startsWith('SELECT 1 FROM cj_l6_expansion_windows'))return result([{ready:1}]);
  if(sql.startsWith('CREATE TABLE'))return result([]);
  if(sql.startsWith('INSERT INTO cj_l6_foreman_dispatches')){if(saved)return result([]);saved={manifest:p[2],sha:p[3],status:'RESERVED'};return result([{id:p[0]}]);}
  if(sql.startsWith('SELECT manifest'))return result([saved]);
  if(sql.startsWith('UPDATE cj_l6_foreman_dispatches')){saved={...saved,status:p[1],report:p[2],sha:p[3]};return result([{}]);}
  if(sql.startsWith('SELECT report'))return result([saved]);
  throw Error('unexpected '+sql);
 }};
 const sample=async()=>({...f.obs.sample,sampleMs:now,cpuUsageMicros:2000000});
 const workers={bitunix_expansion:async(_db,options)=>{assert.equal(saved.status,'RESERVED');assert.deepEqual(options,{limit:1,elapsedBudgetMs:45000});invocations++;return {status:'EXPANSION_BATCH_COMPLETE',samples:[{status:'VERIFIED',bars:480,sourceSha256:hash}]};}};
 const opts={env:f.env,now,sample,workers};const r=await runApprovedDispatch(db,opts);
 assert.equal(r.status,'DISPATCH_ATTEMPT_VERIFIED');assert.equal(r.outcome.verifiedUnits,1);assert.equal(r.paidCalls,0);assert.equal(invocations,1);
 const repeat=await runApprovedDispatch(db,opts);assert.equal(repeat.status,'DISPATCH_DAILY_ATTEMPT_ALREADY_CLAIMED');assert.equal(invocations,1);
});

test('adaptive dispatch worker only claims one existing bounded training case and never seeds proposals',async()=>{
 const queries=[];
 const db={async query(sql,p=[]){queries.push({sql,p});
  if(sql.includes('pg_database_size'))return {rows:[{bytes:500000000}]};
  if(sql.startsWith('CREATE TABLE')||sql.startsWith('UPDATE cj_adaptive_research'))return {rows:[]};
  if(sql.startsWith('WITH next'))return {rows:[]};
  if(sql.startsWith('SELECT status,count'))return {rows:[]};
  throw Error('unexpected '+sql);
 }};
 const r=await runAdaptiveResearch(db,{dispatchOnly:true,maxCases:1});
 assert.equal(r.status,'NO_DUE_ADAPTIVE');assert.equal(r.proposed,0);
 const claim=queries.filter(x=>x.sql.startsWith('WITH next'));assert.equal(claim.length,1);assert.match(claim[0].sql,/LIMIT 1/);assert.equal(claim[0].p[1],true);assert.deepEqual(claim[0].p[2],['1d','4h','1h']);
 assert.ok(!queries.some(x=>x.sql.includes('FROM cj_autonomous_experiments p LEFT JOIN')));
});
test('adaptive dispatch verifies persisted training evidence and never auto-repeats',async()=>{
 const f=fixture('adaptive_research');let saved=null,invocations=0;
 const evidence={protocol:ADAPTIVE_VERSION,source:'Bitunix',symbol:'BTCUSDT',timeframe:'1h',channel:'momentum',decision:'RETAIN_ORIGINAL_AND_ARCHIVE_COUNTEREVIDENCE',delta:{matched:0,precision:0,grossBps:0},holdoutUsed:false,noPromotion:true,noTrading:true};
 const body=JSON.stringify(evidence),digest=sha(body),jobId='c'.repeat(64),result=rows=>({rowCount:rows.length,rows});
 const db={async query(sql,p=[]){
  if(sql.includes('FROM cj_llm_research_attempts'))return result([f.aiRow]);
  if(sql.includes('FROM cj_l6_foreman_observations'))return result([f.obsRow]);
  if(sql.includes('FROM cj_l6_foreman_dispatch_shadows'))return result([f.shadowRow]);
  if(sql.includes('pg_database_size'))return result([{bytes:500000000}]);
  if(sql.startsWith('SELECT 1 FROM cj_adaptive_research'))return result([{}]);
  if(sql.startsWith('CREATE TABLE'))return result([]);
  if(sql.startsWith('INSERT INTO cj_l6_foreman_dispatches')){if(saved)return result([]);saved={manifest:p[2],sha:p[3],status:'RESERVED'};return result([{}]);}
  if(sql.startsWith('SELECT manifest'))return result([saved]);
  if(sql.includes('FROM cj_adaptive_research WHERE id=')){assert.equal(p[0],jobId);return result([{report:body,sha:digest}]);}
  if(sql.startsWith('UPDATE cj_l6_foreman_dispatches')){saved={...saved,status:p[1],report:p[2],sha:p[3]};return result([{}]);}
  if(sql.startsWith('SELECT report'))return result([saved]);
  throw Error('unexpected '+sql);
 }};
 const sample=async()=>({...f.obs.sample,sampleMs:now,cpuUsageMicros:2000000});
 const workers={adaptive_research:async(_db,options)=>{assert.equal(saved.status,'RESERVED');assert.deepEqual(options,{dispatchOnly:true,maxCases:1});invocations++;return {status:'COMPLETED',jobId,reportSha256:digest,source:evidence.source,symbol:evidence.symbol,timeframe:evidence.timeframe,channel:evidence.channel,decision:evidence.decision,delta:evidence.delta,noTrading:true};}};
 const opts={env:f.env,now,sample,workers};const r=await runApprovedDispatch(db,opts);
 assert.equal(r.status,'DISPATCH_ATTEMPT_VERIFIED');assert.equal(r.outcome.verifiedUnits,1);assert.equal(r.outcome.holdoutUsed,false);assert.equal(r.paidCalls,0);assert.equal(invocations,1);
 assert.equal((await runApprovedDispatch(db,opts)).status,'DISPATCH_DAILY_ATTEMPT_ALREADY_CLAIMED');assert.equal(invocations,1);
});
