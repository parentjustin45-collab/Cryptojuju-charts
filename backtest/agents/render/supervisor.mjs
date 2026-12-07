/*
 * CryptoJuju Render research supervisor.
 * One controlled research subprocess at a time; no keys, no orders, no code writes.
 * This is a deterministic runner, NOT yet autonomous LLM research.
 */
import {createServer} from 'node:http';
import {spawn,execFileSync} from 'node:child_process';
import {mkdir,readFile,access,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {SPECIALISTS,dueSpecialists,utcSlot,assessBitunixData,summarizeDiagnostics} from './plan.mjs';
import {initializeSpecialistMemory} from './knowledge.mjs';
import {initializeArchive,archiveAgentArtifacts,archiveCapacity} from './archive.mjs';
import {runHistoricalBridgeIfEnabled} from './historical-bridge-scheduler.mjs';
import {runBinanceBatch,runBinanceExpansionBatch,runBinanceCohort3Batch} from './binance-library.mjs';
import {runBinanceBaselineCampaign,baselineAdmissionReady} from './binance-baseline-campaign.mjs';
import {runOlderHistoryBatch} from './older-history-worker.mjs';
import {runOlderDiagnostic} from './older-history-diagnostic.mjs';
import {runPepeAnchorRecovery} from './older-pepe-anchor-recovery.mjs';
import {runPepeGapProbe} from './older-pepe-gap-probe.mjs';
import {runBinanceGapDiagnostic} from './binance-gap-diagnostic.mjs';
import {runPepeFineProbe} from './older-pepe-fine-probe.mjs';
import {runBinanceGapMerge} from './binance-gap-merge.mjs';
import {repairSlot,runReservedBinanceRepair} from './binance-repair-schedule.mjs';
import {runHistoricalIntegrityAudit} from './historical-integrity-audit.mjs';
import {runBinanceCompositeIntegration} from './binance-composite-integration.mjs';
import {runPepeScreenProbe} from './older-pepe-screen-probe.mjs';
import {runPepePartial} from './older-pepe-partial.mjs';
import {runPepeIntegration} from './older-pepe-integrate.mjs';
import {dryRunLlm,runLlmResearch} from './llm-research.mjs';
import {runLevel5Pilot} from './level5-vector-diagnostic.mjs';
import {runStructuredExecution} from './level5-structured-execution.mjs';
import {auditFeedback} from './level5-rule-contract.mjs';
import {runAdaptiveResearch} from './adaptive-research.mjs';
import {runAutonomousExperiment} from './autonomous-experiment-worker.mjs';
import {runHistoricalBackfillBatch} from './historical-backfill-worker.mjs';
import {runEligibleMultiYearReplay} from './historical-replay-worker.mjs';
import {runSegmentMissionTick,missionSlot} from './historical-segmented-missions.mjs';
import {isFiveByFive} from './five-by-five.mjs';
import {runExpansionPreflight} from './level6-expansion-plan.mjs';
import {runExpansionBatch} from './level6-expansion-worker.mjs';
// Reuse only existing regular collection slots. The third cohort's preflight fails closed until cohort 2 is complete.
const runRegularExpansion=(db,opts={})=>runExpansionBatch(db,{...opts,cohort3:process.env.CJ_BITUNIX_COHORT3_ENABLED==='1'});
import {runCrossExchangePilot} from './level6-cross-exchange.mjs';
import {runAdvancedPilot} from './level6-advanced-pilot.mjs';
import {runThresholdPilot} from './level6-threshold-pilot.mjs';
import {runConfluencePilot} from './level6-confluence-pilot.mjs';
import {runValidationPilot} from './level6-validation-worker.mjs';
import {createDrainableCycle} from './drainable-cycle.mjs';
import {observePool,observePhase} from './pg-performance-observation.mjs';
import {runDec04Repair} from './dec04-binance-repair.mjs';
import {runXrpRepair} from './binance-xrp-repair.mjs';
import {runForemanObservation} from './level6-foreman.mjs';
import {dryRunForemanAi,runForemanAi} from './level6-foreman-ai.mjs';
import {runDispatchShadow} from './level6-foreman-dispatch-shadow.mjs';
import {runApprovedDispatch,configuration as dispatchConfiguration} from './level6-foreman-dispatch.mjs';
import {runForemanSequence} from './level6-foreman-sequence.mjs';
import {inspectRenewal,runRenewalAi,renewalDispatchEnvironment} from './level6-foreman-renewal.mjs';
import {inspectRecurring,runRecurringAi,recurringDispatchEnvironment} from './level6-foreman-recurring.mjs';
const recurringEnabled=()=>process.env.CJ_L6_FOREMAN_RECURRING_ENABLED==='1';
const renewalEnv=db=>recurringEnabled()?recurringDispatchEnvironment(db):renewalDispatchEnvironment(db);

const ROOT=fileURLToPath(new URL('../../../',import.meta.url));
const RESEARCH_SOURCE_COMMIT=(()=>{
  try{
    const commit=execFileSync('git',['rev-parse','HEAD'],{
      cwd:ROOT,encoding:'utf8',timeout:2000,stdio:['ignore','pipe','ignore']
    }).trim();
    return /^[a-f0-9]{40}$/i.test(commit)?commit:null;
  }catch{return null;}
})();
const OUTPUT_LIMIT=12000;
const outFolder=slot=>join(tmpdir(),'cryptojuju-agent-research',slot.slice(0,13).replaceAll(':','-'));
const truncated=(s,max=OUTPUT_LIMIT)=>String(s??'').slice(-max);

function commandFor(agent,slot){
  const folder=outFolder(slot);
  switch(agent.id){
    case 'bitunix-data': return {file:'backtest/agents/run-bitunix-data-pilot.mjs',
      args:[join(folder,'data')],env:{CJ_DATA_PILOT_BARS:'480'}};
    case 'vector': return {file:'backtest/agents/run-vector-v11-pilot.mjs',
      args:[join(folder,'data')],env:{}};
    case 'momentum': return {file:'backtest/agents/run-render-indicator-pilot.mjs',
      args:['momentum',join(folder,'data')],env:{}};
    case 'speed': return {file:'backtest/agents/run-render-indicator-pilot.mjs',
      args:['speed',join(folder,'data')],env:{}};
    case 'cipher': return isFiveByFive()
      ? {file:'backtest/agents/run-cj-cipher-five-by-five.mjs',
        args:[join(folder,'data'),join(folder,'cipher')],env:{}}
      : {file:'backtest/agents/run-cj-cipher-pilot.mjs',
        args:[join(folder,'cipher')],env:{}};
    default: throw Error('No subprocess for '+agent.id);
  }
}

export async function executeResearchProcess(agent,slot,{spawnImpl=spawn}={}){
  const command=commandFor(agent,slot);
  await mkdir(outFolder(slot),{recursive:true});
  const executable=process.execPath;
  const env={...process.env,...command.env};
  // Never enable trading or allow a child to deploy code.
  delete env.BITUNIX_API_KEY;delete env.BITUNIX_API_SECRET;
  delete env.GITHUB_TOKEN;delete env.GH_TOKEN;delete env.OPENAI_API_KEY;
  // Research children use public Bitunix only; keep DB secrets in supervisor.
  delete env.DATABASE_URL;
  env.CJ_TRADING_ENABLED='0';
  const started=Date.now();
  const result=await new Promise(resolve=>{
    let stdout='',stderr='',done=false,timedOut=false;
    const child=spawnImpl(executable,[command.file,...command.args],
      {cwd:ROOT,env,stdio:['ignore','pipe','pipe'],shell:false});
    const finish=(exitCode,error=null)=>{
      if(done)return;done=true;clearTimeout(timer);
      resolve({exitCode,elapsedMs:Date.now()-started,timedOut,
        stdout:truncated(stdout),stderr:truncated(stderr),
        error:error?String(error.message??error):null});
    };
    child.stdout?.on('data',chunk=>{stdout=truncated(stdout+chunk);});
    child.stderr?.on('data',chunk=>{stderr=truncated(stderr+chunk);});
    child.on('error',e=>finish(null,e));
    child.on('close',code=>finish(code));
    const timer=setTimeout(()=>{timedOut=true;child.kill('SIGKILL');},agent.timeoutMs);
  });
  let status=result.exitCode===0&&!result.timedOut?'EXECUTED_RESEARCH_ONLY':'BLOCKED';
  let evidence={exitCode:result.exitCode,elapsedMs:result.elapsedMs,
    timedOut:result.timedOut,stdout:result.stdout,stderr:result.stderr,error:result.error};
  if(agent.id==='bitunix-data'){
    try {
      const summary=JSON.parse(await readFile(join(outFolder(slot),'data','summary.json'),'utf8'));
      const assessment=assessBitunixData(summary);
      status=(result.exitCode===0 && !result.timedOut && !result.error)
        ? assessment.status:'BLOCKED';
      evidence={...evidence,checks:summary.checks.map(c=>({
        symbol:c.symbol,timeframe:c.timeframe,acceptedBars:c.acceptedBars,
        consistencyStatus:c.consistencyStatus,sha256:c.sha256,status:c.status,
        reason:c.reason??null,anchorBars:c.anchorBars??null,recovered:c.recovered===true,
        failureDetails:c.failureDetails??null
      })),assessment};
    }catch(err){
      status='BLOCKED';evidence={...evidence,assessment:{reason:String(err?.message??err)}};
    }
  }
  if(agent.id==='momentum'||agent.id==='speed'){
    try{
      const summary=JSON.parse(await readFile(
        join(outFolder(slot),'data',agent.id+'-render-summary.json'),'utf8'));
      const count=isFiveByFive()?25:9;
      const expected=agent.id==='momentum'
        ?'MOMENTUM_FUSION_'+count+'_DOUBLE_READ_CASES_READY'
        :'SPEED_V3_'+count+'_DOUBLE_READ_CASES_READY';
      const ok=summary.kind===agent.id&&summary.status===expected &&
        summary.passed===count&&summary.blocked===0&&summary.cases?.length===count &&
        summary.cases.every(c=>c.status==='VALIDATED_RESEARCH_ONLY'&&
          /^[a-f0-9]{64}$/i.test(c.sourceSha256??'')&&
          Number.isSafeInteger(c.closingEndTime)&&
          c.evidence?.sampledPrefixChecks===3);
      status=(status==='EXECUTED_RESEARCH_ONLY'&&ok)
        ?status:'BLOCKED';
      evidence={...evidence,summary:{protocol:summary.protocol,
        status:summary.status,cases:summary.cases?.length??0,
        passed:summary.passed,blocked:summary.blocked,
        descriptiveResults:summary.cases.map(c=>({
          symbol:c.symbol,timeframe:c.timeframe,status:c.status,
          evidence:c.evidence,sourceSha256:c.sourceSha256
        }))}};
    }catch(err){
      status='BLOCKED';evidence={...evidence,
        reason:'MISSING_OR_INVALID_SPECIALIST_SUMMARY',
        message:String(err?.message??err)};
    }
  }
  if(agent.id==='vector' || agent.id==='cipher'){
    try {
      const file=agent.id==='vector'
        ? join(outFolder(slot),'data','vector-v11-summary.json')
        : join(outFolder(slot),'cipher','cj-cipher-pilot-summary.json');
      const summary=JSON.parse(await readFile(file,'utf8'));
      const cases=Array.isArray(summary.cases)?summary.cases:[];
      const expectedCount=isFiveByFive()?25:9;
      const accepted=agent.id==='vector'
        ? summary.status==='RESEARCH_SIGNAL_REPLAY_COMPLETE' &&
          cases.length===expectedCount && summary.passed===expectedCount && summary.blocked===0 &&
          summary.candidateComparisonsPassed===expectedCount && summary.candidateComparisonsBlocked===0
        : isFiveByFive()
          ? summary.status==='CIPHER_25_MARKETS_MTF_PILOT_COMPLETE' &&
            cases.length===25 && summary.validated===25 && summary.blocked===0
          : summary.status==='CIPHER_3_MARKETS_FIRST_PILOT_COMPLETE' &&
            cases.length===3 && summary.validated===3 && summary.blocked===0;
      status=(status==='EXECUTED_RESEARCH_ONLY' && accepted)?status:'BLOCKED';
      evidence={...evidence,summary:{protocol:summary.protocol,status:summary.status,
        cases:cases.length,passed:summary.passed??summary.validated,
        blocked:summary.blocked??null,metadataError:summary.metadataError??null,
        fatalError:summary.fatalError??null,
        caseMetrics:agent.id==='vector'?cases.map(x=>({
          symbol:x.symbol,timeframe:x.timeframe,status:x.status,
          signals:x.signals,holdoutTrades:x.holdoutTrades,
          trainingTrades:x.trainingTrades,v12Status:x.v12Status,
          noLookaheadPrefixChecks:x.noLookaheadPrefixChecks
        })):undefined}};
    }catch(err){
      status='BLOCKED';
      evidence={...evidence,reason:'MISSING_OR_INVALID_SPECIALIST_SUMMARY',
        message:String(err?.message??err)};
    }
  }
  return {status,evidence};
}

export async function initializeDb(){
  const url=process.env.DATABASE_URL;
  if(!url)throw Error('DATABASE_URL missing: no persistent research is permitted');
  const {default:pg}=await import('pg');
  const db=new pg.Pool({connectionString:url,max:1,connectionTimeoutMillis:7000});
  await db.query(
    "CREATE TABLE IF NOT EXISTS cj_agent_runs ("+
    "agent text NOT NULL, slot timestamptz NOT NULL, "+
    "status text NOT NULL, exit_code integer, "+
    "started_at timestamptz NOT NULL DEFAULT now(), "+
    "finished_at timestamptz, evidence jsonb, "+
    "PRIMARY KEY(agent, slot))");
  await initializeSpecialistMemory(db);
  await initializeArchive(db);
  return db;
}

async function claim(db,id,slot){
  const r=await db.query(
    "INSERT INTO cj_agent_runs(agent,slot,status) VALUES($1,$2,'RUNNING') "+
    "ON CONFLICT(agent,slot) DO NOTHING RETURNING agent",[id,slot]);
  return r.rowCount===1;
}
async function record(db,id,slot,result){
  await db.query(
    "UPDATE cj_agent_runs SET status=$3,exit_code=$4,evidence=$5,finished_at=now() "+
    "WHERE agent=$1 AND slot=$2",
    [id,slot,result.status,result.evidence?.exitCode??null,JSON.stringify(result.evidence??{})]);
}
export async function hasVectorSourceFiles(slot,{accessImpl=access}={}){
  const dir=join(outFolder(slot),'data');
  for(const symbol of ['BTCUSDT','ETHUSDT','SOLUSDT']){
    for(const timeframe of ['15m','1h','4h']){
      for(const suffix of ['.json','-repeatability.json']){
        try{await accessImpl(join(dir,symbol+'-'+timeframe+suffix));}
        catch{return false;}
      }
    }
  }
  return true;
}

async function priorReports(db,slot) {
  const r=await db.query(
    "SELECT agent,status,exit_code,evidence FROM cj_agent_runs "+
    "WHERE slot=$1 AND agent <> 'diagnostics' ORDER BY agent",[slot]);
  return r.rows;
}

export function parseAllowedSpecialists(raw){
  if(typeof raw!=='string'||!raw.trim())return [];
  const ids=raw.split(',').map(s=>s.trim());
  const known=new Set(SPECIALISTS.map(x=>x.id));
  if(ids.some(id=>!known.has(id))||new Set(ids).size!==ids.length)
    throw Error('CJ_AGENT_ALLOWED_IDS must list distinct known specialists');
  return ids;
}

export async function runDueCycle(db,now=new Date(),{
  executor=executeResearchProcess,allowedIds=[],sourceFilesReady=hasVectorSourceFiles,
  archiveRun=archiveAgentArtifacts,capacityReader=archiveCapacity
}={}){
  if(!Array.isArray(allowedIds)||allowedIds.some(id=>!SPECIALISTS.some(a=>a.id===id)))
    throw Error('Invalid explicit specialist allowlist');
  const allow=new Set(allowedIds);
  const slot=utcSlot(now),completed=[];
  for(const agent of dueSpecialists(now).filter(a=>allow.has(a.id))){
    if(!(await claim(db,agent.id,slot)))continue;
    let result,refreshedInput=null,didExecute=false;
    try{
      if(['vector','momentum','speed'].includes(agent.id)){
        const data=await db.query(
          "SELECT status FROM cj_agent_runs WHERE agent='bitunix-data' AND slot=$1",[slot]);
        if(data.rows[0]?.status!=='DATA_READY_FOR_RESEARCH_ONLY'){
          result={status:'BLOCKED',evidence:{reason:'DEPENDENCY_BITUNIX_DATA_NOT_READY'}};
        }else if(!(await sourceFilesReady(slot))){
          // Render uses an ephemeral filesystem: the validated DB record can
          // outlive the actual candle files after a service deployment.
          // Rehydrate ONLY from fresh, independently verified public candles.
          // The old DB data result is not treated as authorization to skip checks.
          const dataAgent=SPECIALISTS.find(a=>a.id==='bitunix-data');
          refreshedInput=await executor(dataAgent,slot);
          if(refreshedInput.status!=='DATA_READY_FOR_RESEARCH_ONLY'){
            result={status:'BLOCKED',
              evidence:{reason:'RESEARCH_INPUT_REHYDRATION_FAILED',
                rehydrationStatus:refreshedInput.status}};
          }
        }
      }
      if(!result && agent.id==='diagnostics'){
        const reports=await priorReports(db,slot);
        const audit=summarizeDiagnostics(reports);
        const cleanupAllowed=reports.length===5 &&
          reports.every(r=>r.status!=='RUNNING' &&
            r.evidence?.reason!=='ARCHIVE_PERSISTENCE_FAILED');
        result={status:'EXECUTED_RESEARCH_ONLY',evidence:{
          ...audit,storage:await capacityReader(db),cleanupAllowed}};
      }else if(!result){
        didExecute=true;
        result=await executor(agent,slot);
      }
    }catch(error){
      result={status:'BLOCKED',evidence:{reason:'UNHANDLED_RESEARCH_ERROR',
        message:String(error?.message??error)}};
    }
    // The process finishing is not a success until every emitted report is
    // archived in PostgreSQL and its manifest read back inside a transaction.
    if(didExecute){
      try {
        const successful=['EXECUTED_RESEARCH_ONLY','DATA_READY_FOR_RESEARCH_ONLY']
          .includes(result.status);
        const receipt=await archiveRun(db,agent.id,slot,{requireSummary:successful});
        result.evidence={...result.evidence,archive:receipt};
      }catch(e){
        result={status:'BLOCKED',evidence:{...result?.evidence,
          preArchiveStatus:result?.status??null,
          reason:'ARCHIVE_PERSISTENCE_FAILED',
          archiveError:String(e?.message??e).slice(0,220)}};
      }
    }
    if(refreshedInput&&result?.status==='EXECUTED_RESEARCH_ONLY'){
      result.evidence={...result.evidence,sourceRehydrated:true,
        rehydrationChecks:refreshedInput.evidence?.checks?.map(
          x=>({symbol:x.symbol,timeframe:x.timeframe,sha256:x.sha256,status:x.status})
        )??[]};
    }
    result.evidence={...result.evidence,researchSourceCommit:RESEARCH_SOURCE_COMMIT};
    await record(db,agent.id,slot,result);
    // Postgres now holds the complete per-hour research output. Avoid slowly
    // filling the ephemeral Render filesystem with yesterday's scratch files.
    // Never clear scratch when any archival failure remains unresolved.
    if(agent.id==='diagnostics' && result.status==='EXECUTED_RESEARCH_ONLY'&&
       result.evidence?.cleanupAllowed){
      try{await rm(outFolder(slot),{recursive:true,force:true});}
      catch(err){console.error('CJ_ARCHIVE_SCRATCH_CLEANUP_FAILED '+
        String(err?.message??err).slice(0,180));}
    }
    completed.push({agent:agent.id,status:result.status,
      elapsedMs:result.evidence?.elapsedMs??null,
      totalChecks:Array.isArray(result.evidence?.checks)?result.evidence.checks.length:null,
      passedChecks:Array.isArray(result.evidence?.checks)
        ?result.evidence.checks.filter(x=>x.status==='DATA_READY_FOR_RESEARCH_ONLY').length:null,
      reason:result.evidence?.assessment?.reason??result.evidence?.reason??null,
      failedChecks:result.evidence?.checks?.filter(x=>x.status!=='DATA_READY_FOR_RESEARCH_ONLY').map(({symbol,timeframe,reason,failureDetails,anchorBars})=>({symbol,timeframe,reason,failureDetails,anchorBars}))??null,
      recoveredChecks:result.evidence?.checks?.filter(x=>x.recovered).map(({symbol,timeframe,anchorBars})=>({symbol,timeframe,anchorBars}))??null,
      sourceRehydrated:result.evidence?.sourceRehydrated??false,
      totalCases:result.evidence?.summary?.cases??null,
      passedCases:result.evidence?.summary?.passed??null,
      archiveFiles:result.evidence?.archive?.files??null,
      databaseBytes:result.evidence?.storage?.dbBytes??null,
      databaseWarning:result.evidence?.storage?.warning??null});
  }
  return {slot,completed};
}

export async function main({afterBaselineComplete=null}={}){
  if(afterBaselineComplete!==null&&typeof afterBaselineComplete!=='function')throw Error('INVALID_BASELINE_CALLBACK');
  if(process.env.CJ_AGENT_RUNTIME_ENABLED!=='1')
    throw Error('Set CJ_AGENT_RUNTIME_ENABLED=1 only after deployment approval');
  const allowedIds=parseAllowedSpecialists(process.env.CJ_AGENT_ALLOWED_IDS);
  if(allowedIds.length===0)
    throw Error('No specialist explicitly enabled: set CJ_AGENT_ALLOWED_IDS');
  console.log('CJ_AGENT_ALLOWED_IDS '+allowedIds.join(','));
  const db=observePool(await initializeDb());
  const expandBinance=async(opts={})=>{
    if(process.env.CJ_XRP_COMPOSITE_REPAIR_ENABLED==='1')try{console.log('CJ_XRP_COMPOSITE_REPAIR '+JSON.stringify(await observePhase('XRP_COMPOSITE_REPAIR',()=>runXrpRepair(db))));}catch(e){console.error('CJ_XRP_COMPOSITE_REPAIR_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'REPAIR_BLOCKED'));}
    const result=await runBinanceExpansionBatch(db,opts);
    // Reuse only the now-idle Binance slot. Never start cohort 3 until both older cohorts are verified.
    if(result.status==='BINANCE_BATCH_COMPLETE'&&result.verifiedArchives===2075&&result.verifiedBars===1597750&&result.results.length===0){
      try{console.log('CJ_DEC04_BINANCE_REPAIR '+JSON.stringify(await observePhase('DEC04_BINANCE_REPAIR',()=>runDec04Repair(db))));}catch(e){console.error('CJ_DEC04_BINANCE_REPAIR_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'REPAIR_BLOCKED'));}
      const cohort3=await runBinanceCohort3Batch(db,opts);
      console.log('CJ_BINANCE_COHORT3 '+JSON.stringify(cohort3));
      // Approved Dec 6: remaining 73 frozen baseline pairs, after exact pilot receipts verified.
      // Reuse existing idle Binance slot and busy gate; no new schedule or paid calls.
      if(baselineAdmissionReady(cohort3)){
        try{const baseline=await observePhase('BINANCE_BASELINE_CAMPAIGN',()=>runBinanceBaselineCampaign(db,{approvedCampaign:true}));console.log('CJ_BINANCE_BASELINE_CAMPAIGN '+JSON.stringify(baseline));
          if(afterBaselineComplete&&baseline.status==='BINANCE_BASELINE_CAMPAIGN_COMPLETE'&&baseline.completedPairs===75&&baseline.completedConfigurations===375)await observePhase('BINANCE_CANDIDATE_CAMPAIGN',()=>afterBaselineComplete(db));}
        catch(e){console.error('CJ_BINANCE_BASELINE_CAMPAIGN_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'BASELINE_CAMPAIGN_BLOCKED'));}
      }
    }
    return result;
  };
  let busy=false,lastCycle=null,lastError=null;
  const tick=async()=>{
    if(busy)return;
    busy=true;
    try {
      const tickStarted=new Date();
      const r=await runDueCycle(db,tickStarted,{allowedIds});
      lastCycle=r.slot;lastError=null;
      for(const outcome of r.completed){
        console.log('CJ_AGENT '+JSON.stringify(outcome));
        if(outcome.databaseBytes!==null)
          console.log('CJ_ARCHIVE_CAPACITY '+JSON.stringify({
            usedBytes:outcome.databaseBytes,warning:outcome.databaseWarning}));
      }
      if(repairSlot(tickStarted)&&(process.env.CJ_BINANCE_GAP_MERGE_ENABLED==='1'||process.env.CJ_BINANCE_COMPOSITE_INTEGRATION_ENABLED==='1')){
        if(r.completed.length)console.log('CJ_BINANCE_REPAIR_SLOT_DEFERRED '+JSON.stringify({slot:repairSlot(tickStarted),reason:'SPECIALIST_CATCHUP',agents:r.completed.map(x=>x.agent)}));
        else try{
          const repair=await runReservedBinanceRepair(db,tickStarted,{merge:runBinanceGapMerge,integrate:runBinanceCompositeIntegration});
          if(repair?.integration)console.log('CJ_BINANCE_COMPOSITE_INTEGRATION '+JSON.stringify(repair.integration));
          if(repair?.merge)console.log('CJ_BINANCE_GAP_MERGE '+JSON.stringify(repair.merge));
          if(repair)console.log('CJ_BINANCE_REPAIR_SLOT '+JSON.stringify(repair));
          if(repair?.integration?.status==='COMPOSITE_INTEGRATION_NO_NEW_WORK'&&repair.integration.verifiedArchives===1775&&repair.integration.verifiedBars===1280806&&process.env.CJ_HISTORICAL_INTEGRITY_AUDIT_ENABLED==='1'){
            try{
              const audit=await runHistoricalIntegrityAudit(db);
              const {results,...summary}=audit;
              console.log('CJ_HISTORICAL_INTEGRITY_AUDIT '+JSON.stringify({...summary,examples:results?.slice(0,2),issues:results?.filter(x=>x.status==='REVIEW_REQUIRED')}));
            }catch(e){console.error('CJ_HISTORICAL_INTEGRITY_AUDIT_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'AUDIT_BLOCKED'));}
          }
        }catch(e){console.error('CJ_BINANCE_REPAIR_SLOT_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'REPAIR_SLOT_BLOCKED'));}
      }
      // Run the historical bridge ONLY once after an actual diagnostics slot.
      // Its failures cannot change prior agent statuses or the next hourly run.
      if(r.completed.some(x=>x.agent==='diagnostics') &&
        process.env.CJ_HISTORICAL_BRIDGE_ENABLED==='1'){
        try{
          const report=await runHistoricalBridgeIfEnabled(db);
          console.log('CJ_HISTORICAL_BRIDGE '+JSON.stringify(report));
        }catch(err){
          console.error('CJ_HISTORICAL_BRIDGE_ERROR '+
            String(err?.message??err).slice(0,220));
        }
      }
      // Historical backfill remains OFF unless explicitly enabled. Its
      // own bounded workload never authorizes indicator code promotion.
      if(r.completed.some(x=>x.agent==='diagnostics') &&
        process.env.CJ_HISTORICAL_BACKFILL_ENABLED==='1'){
        try{
          const count=Number(process.env.CJ_HISTORICAL_BACKFILL_BATCH??3);
          const report=await runHistoricalBackfillBatch(db,{limit:count});
          console.log('CJ_HISTORICAL_BACKFILL '+JSON.stringify(report));
        }catch(err){
          console.error('CJ_HISTORICAL_BACKFILL_ERROR '+
            String(err?.message??err).slice(0,220));
        }
      }
      // Five-indicator two-year replay is opt-in. A pair MUST have every
      // closed bar, verified SHA and official Bitunix price precision.
      // No automatic strategy optimization, trading or change to main.
      if(r.completed.some(x=>x.agent==='diagnostics') &&
        process.env.CJ_HISTORICAL_REPLAY_ENABLED==='1'){
        try{
          const report=await runEligibleMultiYearReplay(db,{maxPairs:1});
          console.log('CJ_HISTORICAL_REPLAY '+JSON.stringify(report));
        }catch(err){
          console.error('CJ_HISTORICAL_REPLAY_ERROR '+
            String(err?.message??err).slice(0,220));
        }
      }
      if(r.completed.some(x=>x.agent==='diagnostics') && process.env.CJ_OLDER_HISTORY_ENABLED==='1'){
        try{const report=await runOlderHistoryBatch(db);console.log('CJ_OLDER_HISTORY '+JSON.stringify(report));if(process.env.CJ_BITUNIX_OLDER_EXPANSION_ENABLED==='1'&&report.status==='OLDER_HISTORY_BATCH_COMPLETE'&&report.attempted===0)console.log('CJ_BITUNIX_OLDER_EXPANSION '+JSON.stringify(await observePhase('BITUNIX_OLDER_IMPORT',()=>runExpansionBatch(db,{older:true,limit:3}))));}
        catch(e){console.error('CJ_OLDER_HISTORY_ERROR '+String(e?.message??e).slice(0,180));}
      }
      if(r.completed.some(x=>x.agent==='diagnostics') && process.env.CJ_AUTONOMOUS_EXPERIMENTS_ENABLED==='1'){
        try{console.log('CJ_AUTONOMOUS_EXPERIMENT '+JSON.stringify(await runAutonomousExperiment(db)));}
        catch(e){console.error('CJ_AUTONOMOUS_EXPERIMENT_ERROR '+String(e?.message??e).slice(0,180));}
      }
      if(process.env.CJ_ADAPTIVE_RESEARCH_ENABLED==='1'&&r.completed.length===0&&new Date().getUTCMinutes()===1){
        try{console.log('CJ_ADAPTIVE_RESEARCH '+JSON.stringify(await runAdaptiveResearch(db)));}
        catch(e){console.error('CJ_ADAPTIVE_RESEARCH_ERROR '+String(e?.message??e).slice(0,180));}
      }
      if(process.env.CJ_LLM_RESEARCH_ENABLED==='1'&&r.completed.length===0&&new Date().getUTCMinutes()===11){
        try{console.log('CJ_LLM_RESEARCH '+JSON.stringify(await runLlmResearch(db)));}
        catch(e){console.error('CJ_LLM_RESEARCH_ERROR '+String(e?.message??e).slice(0,180));}
      }
      if(process.env.CJ_L5_STRUCTURED_EXECUTION_ENABLED==='1'&&r.completed.length===0&&new Date().getUTCMinutes()===13){
        try{console.log('CJ_L5_STRUCTURED_EXECUTION '+JSON.stringify(await runStructuredExecution(db)));}
        catch{console.error('CJ_L5_STRUCTURED_EXECUTION_ERROR');}
      }
      if(process.env.CJ_L5_REFINEMENT_ENABLED==='1'&&r.completed.length===0&&new Date().getUTCMinutes()===23){
        try{console.log('CJ_L5_REFINEMENT '+JSON.stringify(await runLlmResearch(db,{followupOnly:true})));}
        catch(e){console.error('CJ_L5_REFINEMENT_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'REFINEMENT_BLOCKED'));}
      }
      if(process.env.CJ_L5_REFINEMENT_ENABLED==='1'&&process.env.CJ_L5_STRUCTURED_EXECUTION_ENABLED==='1'&&r.completed.length===0&&new Date().getUTCMinutes()===25){
        try{console.log('CJ_L5_STRUCTURED_EXECUTION '+JSON.stringify(await runStructuredExecution(db)));}
        catch{console.error('CJ_L5_STRUCTURED_EXECUTION_ERROR');}
      }
      if(process.env.CJ_L6_PREFLIGHT_ENABLED!=='0'&&r.completed.length===0&&new Date().getUTCMinutes()===35){
        try{console.log('CJ_L6_PREFLIGHT '+JSON.stringify(await runExpansionPreflight(db)));}
        catch(e){console.error('CJ_L6_PREFLIGHT_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'PREFLIGHT_BLOCKED'));}
      }
      if(process.env.CJ_L6_EXPANSION_ENABLED==='1'&&r.completed.length===0&&[39,49].includes(new Date().getUTCMinutes())){
        try{console.log('CJ_L6_EXPANSION '+JSON.stringify(await observePhase('BITUNIX_IMPORT',()=>runRegularExpansion(db,{canonicalCount:false}))));}
        catch(e){console.error('CJ_L6_EXPANSION_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'EXPANSION_BLOCKED'));}
      }
      if(process.env.CJ_L6_CROSS_EXCHANGE_ENABLED==='1'&&r.completed.length===0&&new Date().getUTCMinutes()===45){
        try{console.log('CJ_L6_CROSS_EXCHANGE '+JSON.stringify(await runCrossExchangePilot(db)));}
        catch(e){console.error('CJ_L6_CROSS_EXCHANGE_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'CROSS_EXCHANGE_BLOCKED'));}
      }
      if(process.env.CJ_L6_ADVANCED_RULES_ENABLED==='1'&&r.completed.length===0&&new Date().getUTCMinutes()===33){
        try{console.log('CJ_L6_ADVANCED_PILOT '+JSON.stringify(await runAdvancedPilot(db)));}
        catch(e){console.error('CJ_L6_ADVANCED_PILOT_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'ADVANCED_PILOT_BLOCKED'));}
      }
      if(process.env.CJ_L6_THRESHOLDS_ENABLED==='1'&&r.completed.length===0&&[31,43,53].includes(new Date().getUTCMinutes())){
        try{console.log('CJ_L6_THRESHOLD_PILOT '+JSON.stringify(await runThresholdPilot(db)));}
        catch(e){console.error('CJ_L6_THRESHOLD_PILOT_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'THRESHOLD_PILOT_BLOCKED'));}
      }
      if(process.env.CJ_L6_CONFLUENCE_ENABLED==='1'&&r.completed.length===0&&[29,41,51].includes(new Date().getUTCMinutes())){
        try{console.log('CJ_L6_CONFLUENCE '+JSON.stringify(await runConfluencePilot(db)));}
        catch(e){console.error('CJ_L6_CONFLUENCE_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'CONFLUENCE_BLOCKED'));}
      }
      if(process.env.CJ_L6_VALIDATION_ENABLED==='1'&&r.completed.length===0&&[19,29,41,51].includes(new Date().getUTCMinutes())){
        try{console.log('CJ_L6_VALIDATION '+JSON.stringify(await runValidationPilot(db)));}
        catch(e){console.error('CJ_L6_VALIDATION_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'VALIDATION_BLOCKED'));}
      }
      if(process.env.CJ_L6_FOREMAN_OBSERVE_ENABLED==='1'&&r.completed.length===0&&[8,18,38,58].includes(new Date().getUTCMinutes())){
        try{console.log('CJ_L6_FOREMAN '+JSON.stringify(await runForemanObservation(db)));}
        catch(e){console.error('CJ_L6_FOREMAN_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'FOREMAN_OBSERVATION_BLOCKED'));}
      }
      if(process.env.CJ_L6_FOREMAN_AI_ENABLED==='1'&&r.completed.length===0&&new Date().getUTCMinutes()===9){
        try{console.log('CJ_L6_FOREMAN_AI '+JSON.stringify(await (recurringEnabled()?runRecurringAi(db):runRenewalAi(db))));}
        catch(e){console.error('CJ_L6_FOREMAN_AI_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'FOREMAN_AI_BLOCKED'));}
      }
      if(process.env.CJ_L6_FOREMAN_DISPATCH_SHADOW_ENABLED==='1'&&r.completed.length===0&&[16,28,48].includes(new Date().getUTCMinutes())){
        try{console.log('CJ_L6_FOREMAN_DISPATCH_SHADOW '+JSON.stringify(await runDispatchShadow(db)));}
        catch(e){console.error('CJ_L6_FOREMAN_DISPATCH_SHADOW_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'DISPATCH_SHADOW_BLOCKED'));}
      }
      // Phase B requires a separately approved exact AI result SHA and an explicit enable flag.
      // Same busy gate and idle slots, no fallback to deterministic ranking.
      if(process.env.CJ_L6_FOREMAN_DISPATCH_SHADOW_ENABLED==='1'&&r.completed.length===0&&[16,28,48].includes(new Date().getUTCMinutes())){
        try{
          const renewal=await renewalEnv(db);
          const {env,...receipt}=renewal;
          if(process.env.CJ_L6_FOREMAN_RENEWAL_ENABLED==='1')console.log('CJ_L6_FOREMAN_RENEWAL_APPROVAL '+JSON.stringify(receipt));
          console.log('CJ_L6_FOREMAN_DISPATCH_LIVE '+JSON.stringify(await runApprovedDispatch(db,{env})));
        }
        catch(e){console.error('CJ_L6_FOREMAN_DISPATCH_LIVE_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'DISPATCH_LIVE_BLOCKED'));}
      }
      if(process.env.CJ_L6_FOREMAN_SEQUENCE_ENABLED==='1'&&r.completed.length===0&&[16,28,48].includes(new Date().getUTCMinutes())){
        try{
          const {env}=await renewalEnv(db);
          console.log('CJ_L6_FOREMAN_SEQUENCE '+JSON.stringify(await runForemanSequence(db,{env})));
        }
        catch(e){console.error('CJ_L6_FOREMAN_SEQUENCE_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'SEQUENCE_BLOCKED'));}
      }
      if(process.env.CJ_OLDER_PEPE_DIAGNOSTIC_ENABLED==='1'&&r.completed.length===0&&[6,36,46].includes(new Date().getUTCMinutes())){
        try{console.log('CJ_OLDER_PEPE_DIAGNOSTIC '+JSON.stringify(await runOlderDiagnostic(db)));}
        catch(e){console.error('CJ_OLDER_PEPE_DIAGNOSTIC_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'PEPE_DIAGNOSTIC_BLOCKED'));}
      }
      if(process.env.CJ_OLDER_PEPE_ANCHOR_RECOVERY_ENABLED==='1'&&r.completed.length===0&&[6,36,46].includes(new Date().getUTCMinutes())){
        try{console.log('CJ_OLDER_PEPE_RECOVERY '+JSON.stringify(await runPepeAnchorRecovery(db)));}
        catch(e){console.error('CJ_OLDER_PEPE_RECOVERY_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'PEPE_RECOVERY_BLOCKED'));}
      }
      if(process.env.CJ_OLDER_PEPE_GAP_PROBE_ENABLED==='1'&&r.completed.length===0&&[6,36,46].includes(new Date().getUTCMinutes())){
        try{console.log('CJ_OLDER_PEPE_GAP_PROBE '+JSON.stringify(await runPepeGapProbe(db)));}
        catch(e){console.error('CJ_OLDER_PEPE_GAP_PROBE_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'PEPE_GAP_PROBE_BLOCKED'));}
      }
      if(r.completed.length===0&&[6,36,46].includes(new Date().getUTCMinutes())){
        if(process.env.CJ_BINANCE_GAP_DIAGNOSTIC_ENABLED==='1'){
          try{console.log('CJ_BINANCE_GAP_DIAGNOSTIC '+JSON.stringify(await runBinanceGapDiagnostic(db)));}
          catch(e){console.error('CJ_BINANCE_GAP_DIAGNOSTIC_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'BINANCE_GAP_DIAGNOSTIC_BLOCKED'));}
        }
        if(process.env.CJ_OLDER_PEPE_FINE_PROBE_ENABLED==='1'){
          try{console.log('CJ_OLDER_PEPE_FINE_PROBE '+JSON.stringify(await runPepeFineProbe(db)));}
          catch(e){console.error('CJ_OLDER_PEPE_FINE_PROBE_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'PEPE_FINE_PROBE_BLOCKED'));}
        }
      }
      if(r.completed.length===0&&[4,24,44].includes(new Date().getUTCMinutes())){
        if(process.env.CJ_OLDER_PEPE_SCREEN_PROBE_ENABLED==='1'){
          try{console.log('CJ_OLDER_PEPE_SCREEN_PROBE '+JSON.stringify(await runPepeScreenProbe(db)));}
          catch(e){console.error('CJ_OLDER_PEPE_SCREEN_PROBE_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'SCREEN_BLOCKED'));}
        }
      }
      if(process.env.CJ_OLDER_PEPE_PARTIAL_ENABLED==='1'&&r.completed.length===0&&[5,25,45].includes(new Date().getUTCMinutes())){
        try{console.log('CJ_OLDER_PEPE_PARTIAL '+JSON.stringify(await runPepePartial(db)));}
        catch(e){console.error('CJ_OLDER_PEPE_PARTIAL_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'PARTIAL_BLOCKED'));}
      }
      if(process.env.CJ_OLDER_PEPE_INTEGRATION_ENABLED==='1'&&r.completed.length===0&&[5,25,45].includes(new Date().getUTCMinutes())){
        try{console.log('CJ_OLDER_PEPE_INTEGRATION '+JSON.stringify(await runPepeIntegration(db)));}
        catch(e){console.error('CJ_OLDER_PEPE_INTEGRATION_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'PARTIAL_INTEGRATION_BLOCKED'));}
      }
      // Opt-in historical pilot; no startup execution, one idle :15 UTC slot.
      // Keep the existing busy gate and never compete with a specialist.
      if(process.env.CJ_SEGMENT_STREAM_MISSIONS_ENABLED==='1'&&missionSlot(tickStarted,r.completed.length)&&new Date().getUTCMinutes()===15){
        try{console.log('CJ_SEGMENT_STREAM_MISSION '+JSON.stringify(await observePhase('SEGMENT_MISSION',async()=> (process.env.CJ_SEGMENT_AUTO_EXPANSION_ENABLED==='1'?(await import('./historical-auto-expansion.mjs')).runApprovedExpansionTick:runSegmentMissionTick)(db,tickStarted,{completed:r.completed.length}))));}
        catch(e){console.error('CJ_SEGMENT_STREAM_MISSION_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'MISSION_BLOCKED'));}
      }
      // Separate source, staggered between specialist slots; one busy gate.
      if(process.env.CJ_BINANCE_ARCHIVES_ENABLED==='1' && r.completed.length===0 && new Date().getUTCMinutes()%10===7){
        try{const result=await runBinanceBatch(db);console.log('CJ_BINANCE_ARCHIVES '+JSON.stringify(result));if(process.env.CJ_BINANCE_EXPANSION_ENABLED==='1'&&result.status==='BINANCE_BATCH_COMPLETE'&&result.verifiedArchives===1775&&result.verifiedBars===1280806&&result.results.length===0)console.log('CJ_BINANCE_EXPANSION '+JSON.stringify(await observePhase('BINANCE_IMPORT',()=>expandBinance())));}
        catch(e){console.error('CJ_BINANCE_ARCHIVES_ERROR '+String(e?.message??e).slice(0,180));}
      }
    }catch(e){
      lastError=String(e?.message??e);
      console.error('CJ_AGENT_CYCLE_ERROR '+lastError);
    }finally{busy=false;}
  };
  const http=process.env.CJ_AGENT_HTTP_DISABLED==='1'?null:createServer((req,res)=>{
    if(req.method!=='GET'||req.url!=='/healthz'){
      res.writeHead(404,{'content-type':'application/json'});res.end('{"error":"not_found"}');return;
    }
    res.writeHead(lastError?503:200,{'content-type':'application/json','cache-control':'no-store'});
    res.end(JSON.stringify({service:'cryptojuju-research',runtime:'DETERMINISTIC_ONLY',
      lastCycle,healthy:!lastError,workInProgress:busy}));
  });
  const port=Number(process.env.PORT??10000);
  if(http)await new Promise(resolve=>http.listen(port,'0.0.0.0',resolve));
  console.log('CJ_AGENT_RUNTIME_DETERMINISTIC '+(http?'port='+port:'embedded=true'));
  const lifecycle=createDrainableCycle(tick,()=>db.end());
  const timer=setInterval(()=>{void lifecycle.tick();},60000);
  timer.unref();
  await lifecycle.tick();
  // Optional ONE guarded bootstrap pass on redeploy, for initial validation.
  // Independent of hourly agent status; never blocks the public API listener.
  if(process.env.CJ_HISTORICAL_BRIDGE_ENABLED==='1' &&
    process.env.CJ_HISTORICAL_BRIDGE_BOOTSTRAP_ON_START==='1'){
    try{
      const report=await runHistoricalBridgeIfEnabled(db);
      console.log('CJ_HISTORICAL_BRIDGE_BOOTSTRAP '+JSON.stringify(report));
    }catch(err){
      console.error('CJ_HISTORICAL_BRIDGE_BOOTSTRAP_ERROR '+
        String(err?.message??err).slice(0,220));
    }
  }
  if(process.env.CJ_HISTORICAL_BACKFILL_ENABLED==='1' &&
    process.env.CJ_HISTORICAL_BACKFILL_BOOTSTRAP_ON_START==='1'){
    try{
      const count=Number(process.env.CJ_HISTORICAL_BACKFILL_BATCH??3);
      const report=await runHistoricalBackfillBatch(db,{limit:count});
      console.log('CJ_HISTORICAL_BACKFILL_BOOTSTRAP '+JSON.stringify(report));
    }catch(err){
      console.error('CJ_HISTORICAL_BACKFILL_BOOTSTRAP_ERROR '+
        String(err?.message??err).slice(0,220));
    }
  }
  // One bounded pass for legacy provenance failures after the new anchor
  // method is deployed. Persisted per-window marker makes restarts idempotent.
  // No normal backfill work here; keep the hourly schedule and quota intact.
  if(process.env.CJ_HISTORICAL_BACKFILL_ENABLED==='1'&&!busy){
    busy=true;
    try{
      const report=await runHistoricalBackfillBatch(db,{limit:10,repairOnly:true});
      console.log('CJ_HISTORICAL_BACKFILL_ANCHOR_REPAIR '+JSON.stringify(report));
    }catch(err){
      console.error('CJ_HISTORICAL_BACKFILL_ANCHOR_REPAIR_ERROR '+String(err?.message??err).slice(0,220));
    }finally{busy=false;}
  }
  if(process.env.CJ_OLDER_HISTORY_ENABLED==='1'&&!busy){
    busy=true;
    try{const report=await runOlderHistoryBatch(db,{limit:3});console.log('CJ_OLDER_HISTORY_BOOTSTRAP '+JSON.stringify(report));if(process.env.CJ_BITUNIX_OLDER_EXPANSION_ENABLED==='1'&&report.status==='OLDER_HISTORY_BATCH_COMPLETE'&&report.attempted===0)console.log('CJ_BITUNIX_OLDER_EXPANSION '+JSON.stringify(await observePhase('BITUNIX_OLDER_IMPORT',()=>runExpansionBatch(db,{older:true,limit:3}))));}
    catch(e){console.error('CJ_OLDER_HISTORY_ERROR '+String(e?.message??e).slice(0,180));}
    finally{busy=false;}
  }
  if(process.env.CJ_AUTONOMOUS_EXPERIMENTS_ENABLED==='1'&&!busy){
    busy=true;
    try{console.log('CJ_AUTONOMOUS_EXPERIMENT_BOOTSTRAP '+JSON.stringify(await runAutonomousExperiment(db)));}
    catch(e){console.error('CJ_AUTONOMOUS_EXPERIMENT_ERROR '+String(e?.message??e).slice(0,180));}
    finally{busy=false;}
  }
  if(process.env.CJ_BINANCE_ARCHIVES_ENABLED==='1'&&!busy){
    busy=true;
    try{const result=await runBinanceBatch(db,{limit:3});console.log('CJ_BINANCE_ARCHIVES_BOOTSTRAP '+JSON.stringify(result));if(process.env.CJ_BINANCE_EXPANSION_ENABLED==='1'&&result.status==='BINANCE_BATCH_COMPLETE'&&result.verifiedArchives===1775&&result.verifiedBars===1280806&&result.results.length===0)console.log('CJ_BINANCE_EXPANSION '+JSON.stringify(await observePhase('BINANCE_IMPORT',()=>expandBinance({limit:3}))));}
    catch(e){console.error('CJ_BINANCE_ARCHIVES_ERROR '+String(e?.message??e).slice(0,180));}
    finally{busy=false;}
  }
  if(process.env.CJ_ADAPTIVE_RESEARCH_ENABLED==='1'&&!busy){
    busy=true;
    try{console.log('CJ_ADAPTIVE_RESEARCH_BOOTSTRAP '+JSON.stringify(await runAdaptiveResearch(db)));}
    catch(e){console.error('CJ_ADAPTIVE_RESEARCH_ERROR '+String(e?.message??e).slice(0,180));}
    finally{busy=false;}
  }
  if(process.env.CJ_LLM_DRY_RUN_ENABLED==='1'&&!busy){
    busy=true;
    try{console.log('CJ_LLM_DRY_RUN '+JSON.stringify(await dryRunLlm(db)));}
    catch(e){console.error('CJ_LLM_DRY_RUN_ERROR '+String(e?.message??e).slice(0,180));}
    finally{busy=false;}
  }
  if(process.env.CJ_LEVEL5_VECTOR_PILOT_ENABLED==='1'&&!busy){
    busy=true;
    try{console.log('CJ_LEVEL5_VECTOR '+JSON.stringify(await runLevel5Pilot(db)));}
    catch(e){console.error('CJ_LEVEL5_VECTOR_ERROR '+String(e?.message??e).slice(0,120));}
    finally{busy=false;}
  }
  if(process.env.CJ_L5_STRUCTURED_EXECUTION_ENABLED==='1'&&!busy){
    busy=true;
    try{console.log('CJ_L5_STRUCTURED_EXECUTION '+JSON.stringify(await runStructuredExecution(db)));}
    catch{console.error('CJ_L5_STRUCTURED_EXECUTION_ERROR');}
    finally{busy=false;}
  }
  if(process.env.CJ_L5_STRUCTURED_RULES_ENABLED==='1'&&!busy){
    busy=true;
    try{console.log('CJ_L5_MEMORY_AUDIT '+JSON.stringify(await auditFeedback(db)));}
    catch(e){console.error('CJ_L5_MEMORY_AUDIT_ERROR '+(/^[A-Z_]+$/.test(e.message)?e.message:'AUDIT_FAILED'));}
    finally{busy=false;}
  }
  // Read-only admission checks enabled by this explicitly approved DEV rollout.
  // Skip startup probe near paid refinement slots; the hourly :35 probe remains.
  if(process.env.CJ_L6_PREFLIGHT_ENABLED!=='0'&&!busy&&![21,22,23,24,25,26].includes(new Date().getUTCMinutes())){
    busy=true;
    try{console.log('CJ_L6_PREFLIGHT '+JSON.stringify(await runExpansionPreflight(db)));}
    catch(e){console.error('CJ_L6_PREFLIGHT_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'PREFLIGHT_BLOCKED'));}
    finally{busy=false;}
  }
  if(process.env.CJ_L6_EXPANSION_ENABLED==='1'&&!busy&&![9,10,11,12,13,21,22,23,24,25,26].includes(new Date().getUTCMinutes())){
    busy=true;
    try{console.log('CJ_L6_EXPANSION_BOOTSTRAP '+JSON.stringify(await observePhase('BITUNIX_IMPORT',()=>runRegularExpansion(db,{limit:3}))));}
    catch(e){console.error('CJ_L6_EXPANSION_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'EXPANSION_BLOCKED'));}
    finally{busy=false;}
  }
  if(process.env.CJ_L6_CROSS_EXCHANGE_ENABLED==='1'&&!busy&&![9,10,11,12,13,21,22,23,24,25,26,39,49].includes(new Date().getUTCMinutes())){
    busy=true;
    try{console.log('CJ_L6_CROSS_EXCHANGE_BOOTSTRAP '+JSON.stringify(await runCrossExchangePilot(db)));}
    catch(e){console.error('CJ_L6_CROSS_EXCHANGE_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'CROSS_EXCHANGE_BLOCKED'));}
    finally{busy=false;}
  }
  if(process.env.CJ_L6_ADVANCED_RULES_ENABLED==='1'&&!busy&&![9,10,11,12,13,21,22,23,24,25,26,39,45,49].includes(new Date().getUTCMinutes())){
    busy=true;
    try{console.log('CJ_L6_ADVANCED_PILOT_BOOTSTRAP '+JSON.stringify(await runAdvancedPilot(db)));}
    catch(e){console.error('CJ_L6_ADVANCED_PILOT_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'ADVANCED_PILOT_BLOCKED'));}
    finally{busy=false;}
  }
  if(process.env.CJ_L6_THRESHOLDS_ENABLED==='1'&&!busy&&![9,10,11,12,13,21,22,23,24,25,26,39,45,49,54,55,56,57].includes(new Date().getUTCMinutes())){
    busy=true;
    try{console.log('CJ_L6_THRESHOLD_PILOT_BOOTSTRAP '+JSON.stringify(await runThresholdPilot(db)));}
    catch(e){console.error('CJ_L6_THRESHOLD_PILOT_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'THRESHOLD_PILOT_BLOCKED'));}
    finally{busy=false;}
  }
  if(process.env.CJ_L6_CONFLUENCE_ENABLED==='1'&&!busy&&![1,7,9,10,11,12,13,17,21,22,23,24,25,26,27,31,33,35,37,39,43,45,47,49,53,54,55,56,57].includes(new Date().getUTCMinutes())){
    busy=true;
    try{console.log('CJ_L6_CONFLUENCE_BOOTSTRAP '+JSON.stringify(await runConfluencePilot(db)));}
    catch(e){console.error('CJ_L6_CONFLUENCE_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'CONFLUENCE_BLOCKED'));}
    finally{busy=false;}
  }
  if(process.env.CJ_L6_VALIDATION_ENABLED==='1'&&!busy&&![1,7,9,10,11,12,13,17,21,22,23,24,25,26,27,31,33,35,37,39,43,45,47,49,53,54,55,56,57].includes(new Date().getUTCMinutes())){
    busy=true;
    try{console.log('CJ_L6_VALIDATION_BOOTSTRAP '+JSON.stringify(await runValidationPilot(db)));}
    catch(e){console.error('CJ_L6_VALIDATION_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'VALIDATION_BLOCKED'));}
    finally{busy=false;}
  }
  if(process.env.CJ_L6_FOREMAN_OBSERVE_ENABLED==='1'&&!busy){
    busy=true;
    try{console.log('CJ_L6_FOREMAN_BOOTSTRAP '+JSON.stringify(await runForemanObservation(db)));}
    catch(e){console.error('CJ_L6_FOREMAN_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'FOREMAN_OBSERVATION_BLOCKED'));}
    finally{busy=false;}
  }
  if(process.env.CJ_L6_FOREMAN_AI_ENABLED==='1'&&!busy){
    busy=true;
    try{console.log('CJ_L6_FOREMAN_AI_DRY_RUN '+JSON.stringify(await dryRunForemanAi(db)));}
    catch(e){console.error('CJ_L6_FOREMAN_AI_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'FOREMAN_AI_BLOCKED'));}
    finally{busy=false;}
  }
  if(process.env.CJ_L6_FOREMAN_DISPATCH_SHADOW_ENABLED==='1'&&!busy){
    busy=true;
    try{console.log('CJ_L6_FOREMAN_DISPATCH_SHADOW_BOOTSTRAP '+JSON.stringify(await runDispatchShadow(db)));}
    catch(e){console.error('CJ_L6_FOREMAN_DISPATCH_SHADOW_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'DISPATCH_SHADOW_BLOCKED'));}
    finally{busy=false;}
  }
  // Startup audit only: never launch a real dispatch on deployment.
  console.log('CJ_L6_FOREMAN_DISPATCH_LIVE_BOOTSTRAP '+JSON.stringify({status:dispatchConfiguration().status,executedTasks:0,paidCalls:0}));
  if(process.env.CJ_OLDER_PEPE_DIAGNOSTIC_ENABLED==='1'&&!busy){
    busy=true;
    try{console.log('CJ_OLDER_PEPE_DIAGNOSTIC_BOOTSTRAP '+JSON.stringify(await runOlderDiagnostic(db)));}
    catch(e){console.error('CJ_OLDER_PEPE_DIAGNOSTIC_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'PEPE_DIAGNOSTIC_BLOCKED'));}
    finally{busy=false;}
  }
  if(process.env.CJ_OLDER_PEPE_ANCHOR_RECOVERY_ENABLED==='1'&&!busy){
    busy=true;
    try{console.log('CJ_OLDER_PEPE_RECOVERY_BOOTSTRAP '+JSON.stringify(await runPepeAnchorRecovery(db)));}
    catch(e){console.error('CJ_OLDER_PEPE_RECOVERY_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'PEPE_RECOVERY_BLOCKED'));}
    finally{busy=false;}
  }
  if(process.env.CJ_OLDER_PEPE_GAP_PROBE_ENABLED==='1'&&!busy){
    busy=true;
    try{console.log('CJ_OLDER_PEPE_GAP_PROBE_BOOTSTRAP '+JSON.stringify(await runPepeGapProbe(db)));}
    catch(e){console.error('CJ_OLDER_PEPE_GAP_PROBE_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'PEPE_GAP_PROBE_BLOCKED'));}
    finally{busy=false;}
  }
  if(process.env.CJ_L6_FOREMAN_RENEWAL_ENABLED==='1'&&!busy){
    busy=true;
    try{console.log('CJ_L6_FOREMAN_RENEWAL_BOOTSTRAP '+JSON.stringify(await (recurringEnabled()?inspectRecurring(db):inspectRenewal(db))));}
    catch(e){console.error('CJ_L6_FOREMAN_RENEWAL_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'RENEWAL_BLOCKED'));}
    finally{busy=false;}
  }
  if(!busy&&(process.env.CJ_BINANCE_GAP_DIAGNOSTIC_ENABLED==='1'||process.env.CJ_OLDER_PEPE_FINE_PROBE_ENABLED==='1')){
    busy=true;
    try{
      if(process.env.CJ_BINANCE_GAP_DIAGNOSTIC_ENABLED==='1')console.log('CJ_BINANCE_GAP_DIAGNOSTIC_BOOTSTRAP '+JSON.stringify(await runBinanceGapDiagnostic(db)));
      if(process.env.CJ_OLDER_PEPE_FINE_PROBE_ENABLED==='1')console.log('CJ_OLDER_PEPE_FINE_PROBE_BOOTSTRAP '+JSON.stringify(await runPepeFineProbe(db)));
    }catch(e){console.error('CJ_HISTORICAL_GAP_DIAGNOSTIC_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'HISTORICAL_GAP_DIAGNOSTIC_BLOCKED'));}
    finally{busy=false;}
  }
  if(!busy&&(process.env.CJ_BINANCE_GAP_MERGE_ENABLED==='1'||process.env.CJ_OLDER_PEPE_SCREEN_PROBE_ENABLED==='1')){
    busy=true;
    try{
      if(process.env.CJ_BINANCE_GAP_MERGE_ENABLED==='1')console.log('CJ_BINANCE_GAP_MERGE_BOOTSTRAP '+JSON.stringify(await runBinanceGapMerge(db)));
    }catch(e){console.error('CJ_BINANCE_GAP_MERGE_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'MERGE_BLOCKED'));}
    try{
      if(process.env.CJ_OLDER_PEPE_SCREEN_PROBE_ENABLED==='1')console.log('CJ_OLDER_PEPE_SCREEN_PROBE_BOOTSTRAP '+JSON.stringify(await runPepeScreenProbe(db)));
    }catch(e){console.error('CJ_OLDER_PEPE_SCREEN_PROBE_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'SCREEN_BLOCKED'));}
    finally{busy=false;}
  }
  if(!busy&&process.env.CJ_OLDER_PEPE_PARTIAL_ENABLED==='1'){
    busy=true;
    try{console.log('CJ_OLDER_PEPE_PARTIAL_BOOTSTRAP '+JSON.stringify(await runPepePartial(db)));}
    catch(e){console.error('CJ_OLDER_PEPE_PARTIAL_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'PARTIAL_BLOCKED'));}
    finally{busy=false;}
  }
  if(!busy&&process.env.CJ_OLDER_PEPE_INTEGRATION_ENABLED==='1'){
    busy=true;
    try{console.log('CJ_OLDER_PEPE_INTEGRATION_BOOTSTRAP '+JSON.stringify(await runPepeIntegration(db)));}
    catch(e){console.error('CJ_OLDER_PEPE_INTEGRATION_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'PARTIAL_INTEGRATION_BLOCKED'));}
    finally{busy=false;}
  }
  if(!busy&&process.env.CJ_BINANCE_COMPOSITE_INTEGRATION_ENABLED==='1'){
    busy=true;
    try{console.log('CJ_BINANCE_COMPOSITE_INTEGRATION_BOOTSTRAP '+JSON.stringify(await runBinanceCompositeIntegration(db)));}
    catch(e){console.error('CJ_BINANCE_COMPOSITE_INTEGRATION_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'COMPOSITE_INTEGRATION_BLOCKED'));}
    finally{busy=false;}
  }
  if(!busy&&process.env.CJ_HISTORICAL_INTEGRITY_AUDIT_ENABLED==='1'){
    busy=true;
    try{
      const audit=await runHistoricalIntegrityAudit(db);
      const {results,...summary}=audit;
      console.log('CJ_HISTORICAL_INTEGRITY_AUDIT_BOOTSTRAP '+JSON.stringify({...summary,examples:results?.slice(0,2),issues:results?.filter(x=>x.status==='REVIEW_REQUIRED')}));
    }catch(e){console.error('CJ_HISTORICAL_INTEGRITY_AUDIT_ERROR '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'AUDIT_BLOCKED'));}
    finally{busy=false;}
  }
  const stop=async()=>{clearInterval(timer);http?.close();console.log('CJ_AGENT_SHUTDOWN_DRAIN_START');try{await lifecycle.stop();console.log('CJ_AGENT_SHUTDOWN_DRAIN_COMPLETE');}catch(e){console.error('CJ_AGENT_SHUTDOWN_DRAIN_ERROR '+String(e?.message??e).slice(0,180));}};
  process.once('SIGTERM',()=>{void stop();});
  process.once('SIGINT',()=>{void stop();});
}
if(process.argv[1] && fileURLToPath(import.meta.url)===fileURLToPath(new URL('file://'+process.argv[1]))) {
  main().catch(e=>{console.error('CJ_AGENT_FATAL '+String(e?.message??e));process.exitCode=1;});
}
