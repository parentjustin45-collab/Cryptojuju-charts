/* Read-only expansion proposal; not a scheduler and never an approval.
 * The existing Daily pilot is intentionally unchanged. */
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import pg from 'pg';
import {buildAdmissionMatrix,detailRoute} from './historical-admission-matrix.mjs';
import {buildAuditedSegmentManifest} from './historical-segmented-input.mjs';
import {verifyStreamManifest} from './historical-segmented-stream.mjs';
import {archivedPrecision} from './historical-segmented-missions.mjs';
import {streamArchiveIdentity} from './historical-segmented-stream-archive.mjs';
import {storageBudget,storageState} from './storage-policy.mjs';
const VERSION='CJ_HISTORICAL_EXPANSION_PREFLIGHT_V1';
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const need=(v,m)=>{if(!v)throw Error(m)};
const block=code=>({status:'EXPANSION_PREFLIGHT_BLOCKED',code,noExecution:true,noTrading:true,paidCalls:0});
const guard=rss=>need(rss()<220*1048576,'EXPANSION_MEMORY');
export function estimateReservation(bars){
 need(Number.isSafeInteger(bars)&&bars>0&&bars<=200000,'EXPANSION_BARS');
 const gzipScenarioBytes=Math.ceil(bars*24716657/200000);
 // Planning allowance, NOT an upper bound: real archive guards still apply.
 return {gzipScenarioBytes,planningReserveBytes:gzipScenarioBytes*3+Math.ceil(bars*830/200000)*65536+4*1048576};
}
export async function prepareExpansion(db,{exchange,symbol,timeframe,segmentIndex=0,allowSharedResearchStep=false,env=process.env,rss=()=>process.memoryUsage().rss,matrixBuilder=buildAdmissionMatrix,manifestBuilder=buildAuditedSegmentManifest,precisionReader=archivedPrecision}={}){
 guard(rss);
 const matrix=await matrixBuilder(),row=matrix.rows.find(x=>x.exchange===exchange&&x.symbol===symbol&&x.timeframe===timeframe);
 need(row&&row.stage>1&&Number.isSafeInteger(segmentIndex)&&segmentIndex>=0,'EXPANSION_SCOPE');
 // Shared research precision is not Binance historical native tick.
 need(exchange!=='BINANCE_UM'||allowSharedResearchStep===true,'EXPANSION_BINANCE_PRECISION_CONSENT_REQUIRED');
 const budget=storageBudget(env);
 const usage=async()=>Number((await db.query('SELECT pg_database_size(current_database())::bigint AS bytes')).rows[0]?.bytes);
 if(storageState(await usage(),budget).warning)return block('EXPANSION_STORAGE');
 const m=await manifestBuilder(db,{exchange,symbol,timeframe,env:{CJ_HISTORICAL_SEGMENTED_INPUT_ENABLED:'1'}});
 if(m.status!=='AUDITED_SEGMENT_MANIFEST_VERIFIED')return {...m,noExecution:true,paidCalls:0};
 guard(rss);verifyStreamManifest(m);
 need(m.exchange===exchange&&m.symbol===symbol&&m.timeframe===timeframe&&m.auditPlanSha256===matrix.auditPlanSha256&&m.startMs===row.startMs&&m.endMs===row.endMs&&m.targetBars===row.targetBars,'EXPANSION_MANIFEST_SCOPE');
 const s=m.segments[segmentIndex];need(s,'EXPANSION_SEGMENT_MISSING');
 const route=detailRoute(s.bars);
 if(!['SHORT_V1','LONG_V2'].includes(route))return block('EXPANSION_'+route);
 const estimate=estimateReservation(s.bars),storage=storageState(await usage(),budget,estimate.planningReserveBytes);
 if(storage.warning)return block('EXPANSION_STORAGE_RESERVATION');
 const precision=await precisionReader(db,{symbol,timeframe,baselineReportSha256:row.baselineReportSha256});
 guard(rss);
 need(Number.isFinite(precision.priceStep)&&precision.priceStep>0&&precision.priceStepSource==='ARCHIVED_BITUNIX_RESEARCH_STEP:'+row.baselineReportSha256,'EXPANSION_PRECISION_PROOF');
 const priceStepSource=exchange==='BINANCE_UM'?'SHARED_BITUNIX_RESEARCH_STEP_NOT_NATIVE_TICK:'+row.baselineReportSha256:precision.priceStepSource;
 const opts={segmentIndex,mode:'frozen',priceStep:precision.priceStep,priceStepSource};
 const proposal={protocol:VERSION,matrixSha256:matrix.matrixSha256,auditPlanSha256:m.auditPlanSha256,stage:row.stage,exchange,symbol,timeframe,manifestSha256:m.manifestSha256,segmentIndex,segment:s,baselineReportSha256:row.baselineReportSha256,priceStep:precision.priceStep,priceStepSource,nativeHistoricalTickVerified:false,detailRoute:route,expectedParentArchiveId:streamArchiveIdentity(m,opts).id,requiredArtifacts:['FROZEN_REPORT','STATE_DETAIL_INDEX'],requiresPriorStageReview:true,requiresExplicitApproval:true,noExecution:true,noTrading:true,noTrainingExport:true,noPromotion:true};
 return {status:'EXPANSION_PROPOSAL_NOT_APPROVED',proposal,proposalSha256:sha(proposal),storage,estimate,estimatePolicy:'PLANNING_SCENARIO_NOT_UPPER_BOUND_RUNTIME_GUARDS_REQUIRED',paidCalls:0,noExecution:true,noTrading:true};
}
export async function runExpansionPreflight({exchange,symbol,timeframe,segmentIndex=0,allowSharedResearchStep=false,env=process.env,Pool=pg.Pool,rss=()=>process.memoryUsage().rss,prepare=prepareExpansion}={}){
 if(!env.DATABASE_URL)return block('DATABASE_URL_MISSING');
 if(rss()>=220*1048576)return block('EXPANSION_MEMORY');
 let pool,client,transaction=false;
 try{
  pool=new Pool({connectionString:env.DATABASE_URL,max:1,connectionTimeoutMillis:5000,statement_timeout:15000,application_name:'cj_expansion_readonly'});
  client=await pool.connect();await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');transaction=true;
  await client.query("SET LOCAL lock_timeout = '2s'");await client.query("SET LOCAL idle_in_transaction_session_timeout = '30s'");
  return {...await prepare(client,{exchange,symbol,timeframe,segmentIndex,allowSharedResearchStep,env:{CJ_ARCHIVE_DISK_BUDGET_BYTES:String(storageBudget(env))},rss}),readOnly:true};
 }catch(e){return block(typeof e?.message==='string'&&/^[A-Z][A-Z0-9_]{2,80}$/.test(e.message)?e.message:'EXPANSION_PREFLIGHT_FAILED');}
 finally{if(client){if(transaction)try{await client.query('ROLLBACK');}catch{}client.release(true);}if(pool)try{await pool.end();}catch{}}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [exchange,symbol,timeframe,index,...flags]=process.argv.slice(2);
 if(!exchange||!symbol||!timeframe||!/^\d+$/.test(index??'')||flags.length>1||flags.some(x=>x!=='--shared-research-step')){console.error('Usage: EXCHANGE SYMBOL TIMEFRAME SEGMENT_INDEX [--shared-research-step]');process.exitCode=2;}
 else{const r=await runExpansionPreflight({exchange,symbol,timeframe,segmentIndex:Number(index),allowSharedResearchStep:flags.length===1});console.log('CJ_EXPANSION_PREFLIGHT '+JSON.stringify(r));if(r.status!=='EXPANSION_PROPOSAL_NOT_APPROVED')process.exitCode=2;}
}

 // First long pilot only: read the completed Daily archives and the existing
 // expansion proposal within the same read-only transaction. Never approve here.
import {verifyCompletedDailyPilot,VERSION as MISSION_VERSION} from './historical-segmented-missions.mjs';
export async function prepareFirstLongPilot(db,opts={}){
 const prior=await verifyCompletedDailyPilot(db);
 const r=await prepareExpansion(db,{...opts,exchange:'BITUNIX',symbol:'BTCUSDT',timeframe:'4h',segmentIndex:0});
 if(r.status!=='EXPANSION_PROPOSAL_NOT_APPROVED')return r;
 const p=r.proposal;need(p.detailRoute==='LONG_V2'&&p.segment.bars===5280,'FIRST_LONG_SCOPE');
 const j={exchange:p.exchange,symbol:p.symbol,timeframe:p.timeframe,mode:'frozen',segmentIndex:p.segmentIndex,manifestSha256:p.manifestSha256,baselineReportSha256:p.baselineReportSha256,expectedArchiveId:p.expectedParentArchiveId,priorReceiptSha256:prior.receiptSha256};
 const plan=JSON.stringify({protocol:MISSION_VERSION,jobs:[j]});
 return {...r,status:'FIRST_LONG_PLAN_PREPARED_NOT_APPROVED',prior,plan,planSha256:createHash('sha256').update(plan).digest('hex')};
}
export async function runFirstLongPreflight(opts={}){
 return runExpansionPreflight({...opts,exchange:'BITUNIX',symbol:'BTCUSDT',timeframe:'4h',segmentIndex:0,prepare:prepareFirstLongPilot});
}
