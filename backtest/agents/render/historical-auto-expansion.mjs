/* User-approved bounded continuation of the existing frozen Bitunix audit.
 * One segment per existing idle hourly slot; immutable admission and receipts in PostgreSQL.
 * No new scheduler, paid calls, promotion, trading, synthetic bars or cross-gap replay. */
import {createHash} from 'node:crypto';
import {FIVE_CRYPTO_SYMBOLS} from './five-by-five.mjs';
import {completeAuditGate,buildAuditedSegmentManifest} from './historical-segmented-input.mjs';
import {prepareExpansion,estimateReservation} from './historical-expansion-preflight.mjs';
import {detailRoute} from './historical-admission-matrix.mjs';
import {missionSlot,initializeMissionQueue,claimMission,executeMission,finishMission,verifyCompletedDailyPilot,verifyCompletedLongPilot} from './historical-segmented-missions.mjs';
import {storageBudget,storageState} from './storage-policy.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),json=x=>JSON.stringify(x),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),need=(v,m)=>{if(!v)throw Error(m)};
export const SCOPE=Object.freeze(FIVE_CRYPTO_SYMBOLS.slice(1).flatMap(symbol=>['1d','4h','1h','30m','15m'].filter(tf=>symbol!=='ETHUSDT'||tf!=='1d').map(timeframe=>Object.freeze({exchange:'BITUNIX',symbol,timeframe}))));
export const ETH_PROOF=Object.freeze({planSha:'2d9c988b58ca92dd772db165e2a2531eaac03d83a3af606dfafeb82ac34f1860',missionId:'3aad65d42dbeb0914150e7bdc46ce12181f763b569397eb2ab861c65c65a5f5c',receiptSha:'0beb4fb39e2f089d32176d8e98321000202020a076fb56e481867d494a6ce4f7',archiveId:'9786941a3372cfbf408e66fb3ae68d082e343bbdf2f93f9a469d11faa66bd2c8',detailId:'bc227e1836e65238e340c7c49ecc6d17a988730f18a27693594f704d1bbdae02'});
export const PLAN_SHA=sha(json(['CJ_BITUNIX_AUTO_EXPANSION_V1',ETH_PROOF,SCOPE]));
const flags=['CJ_SEGMENT_STREAM_MISSIONS_ENABLED','CJ_HISTORICAL_SEGMENT_STREAM_ARCHIVE_ENABLED','CJ_HISTORICAL_SEGMENT_STREAM_ENABLED','CJ_HISTORICAL_SEGMENTED_INPUT_ENABLED','CJ_HISTORICAL_SEGMENT_FROZEN_ENABLED','CJ_HISTORICAL_SEGMENT_STATE_DETAIL_ENABLED','CJ_HISTORICAL_SEGMENT_STATE_STREAM_ENABLED'];
const result=(status,extra={})=>({status,planSha256:PLAN_SHA,...extra,paidCalls:0,noTrading:true,noPromotion:true,noTrainingExport:true});
export function enabled(env){return env.CJ_SEGMENT_AUTO_EXPANSION_ENABLED==='1'&&env.CJ_SEGMENT_AUTO_EXPANSION_APPROVED_SHA===PLAN_SHA&&flags.every(k=>env[k]==='1');}
async function init(db){
 await initializeMissionQueue(db,{hash:PLAN_SHA,jobs:[]});
 await db.query("CREATE TABLE IF NOT EXISTS cj_segment_expansion_admissions(plan_sha char(64) NOT NULL,priority int NOT NULL,spec text NOT NULL,spec_sha char(64) NOT NULL,PRIMARY KEY(plan_sha,priority))");
 await db.query("CREATE TABLE IF NOT EXISTS cj_segment_expansion_readbacks(plan_sha char(64) NOT NULL,id char(64) NOT NULL,receipt_sha char(64) NOT NULL,proof text NOT NULL,proof_sha char(64) NOT NULL,PRIMARY KEY(plan_sha,id))");
}
export function makeAdmission(pair,priority,m,proposals){
 need(pair&&json(pair)===json(SCOPE[priority])&&m.status==='AUDITED_SEGMENT_MANIFEST_VERIFIED'&&m.exchange===pair.exchange&&m.symbol===pair.symbol&&m.timeframe===pair.timeframe&&hex(m.manifestSha256)&&m.segments.length>0&&m.segments.length<=16&&m.verifiedBars+m.excludedBars===m.targetBars&&m.segments.reduce((n,s)=>n+s.bars,0)===m.verifiedBars,'AUTO_EXPANSION_MANIFEST');
 const jobs=[],insufficient=[];
 for(const [i,segment] of m.segments.entries()){
  const route=detailRoute(segment.bars);
  if(route==='INSUFFICIENT_CONTEXT'){insufficient.push({segmentIndex:i,bars:segment.bars});continue}
  need(route!=='EXCEEDS_TESTED_CAPACITY','AUTO_EXPANSION_CAPACITY');
  const r=proposals.find(x=>x.proposal?.segmentIndex===i),p=r?.proposal;
  need(r?.status==='EXPANSION_PROPOSAL_NOT_APPROVED'&&r.storage?.warning===false&&r.proposalSha256===sha(json(p))&&p.exchange===pair.exchange&&p.symbol===pair.symbol&&p.timeframe===pair.timeframe&&p.manifestSha256===m.manifestSha256&&p.detailRoute===route&&json(p.segment)===json(segment)&&hex(p.expectedParentArchiveId)&&hex(p.baselineReportSha256)&&p.noExecution===true&&p.noTrading===true&&p.noTrainingExport===true,'AUTO_EXPANSION_PROPOSAL');
  const j={...pair,timeframe:pair.timeframe,mode:'frozen',segmentIndex:i,manifestSha256:m.manifestSha256,baselineReportSha256:p.baselineReportSha256,expectedArchiveId:p.expectedParentArchiveId,detailRoute:route,bars:segment.bars,priority:priority*100+i};
  jobs.push({...j,id:sha(json([PLAN_SHA,j]))});
 }
 need(jobs.length>0,'AUTO_EXPANSION_NO_ELIGIBLE_SEGMENT');
 return {pair,priority,manifestSha256:m.manifestSha256,targetBars:m.targetBars,verifiedBars:m.verifiedBars,excludedBars:m.excludedBars,insufficient,jobs};
}
async function readAdmissions(db){
 const q=await db.query('SELECT priority,spec,trim(spec_sha) AS sha FROM cj_segment_expansion_admissions WHERE plan_sha=$1 ORDER BY priority',[PLAN_SHA]);
 return q.rows.map((r,i)=>{need(r.priority===i&&sha(r.spec)===r.sha,'AUTO_EXPANSION_ADMISSION_SHA');const x=JSON.parse(r.spec);need(x.priority===i&&json(x.pair)===json(SCOPE[i])&&x.jobs.length>0&&x.jobs.every(j=>{const {id,...body}=j;return id===sha(json([PLAN_SHA,body]))&&j.symbol===x.pair.symbol&&j.timeframe===x.pair.timeframe&&j.manifestSha256===x.manifestSha256;}),'AUTO_EXPANSION_ADMISSION_SCOPE');return x;});
}
async function storeAdmission(db,a){
 const spec=json(a),hash=sha(spec);
 await db.query('INSERT INTO cj_segment_expansion_admissions(plan_sha,priority,spec,spec_sha) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[PLAN_SHA,a.priority,spec,hash]);
 const q=await db.query('SELECT trim(spec_sha) AS sha FROM cj_segment_expansion_admissions WHERE plan_sha=$1 AND priority=$2',[PLAN_SHA,a.priority]);need(q.rowCount===1&&q.rows[0].sha===hash,'AUTO_EXPANSION_ADMISSION_CHANGED');
}
async function readStates(db){const q=await db.query("SELECT trim(id) AS id,status,attempts,report,trim(report_sha) AS sha FROM cj_segment_stream_missions WHERE plan_sha=$1 ORDER BY priority",[PLAN_SHA]);return new Map(q.rows.map(r=>[r.id,r]));}
async function verifyOnce(db,id,receipt,verify){
 need(hex(receipt),'AUTO_EXPANSION_RECEIPT');
 const q=await db.query('SELECT trim(receipt_sha) AS receipt,proof,trim(proof_sha) AS sha FROM cj_segment_expansion_readbacks WHERE plan_sha=$1 AND id=$2',[PLAN_SHA,id]);
 if(q.rowCount){const r=q.rows[0];need(r.receipt===receipt&&sha(r.proof)===r.sha&&JSON.parse(r.proof).receiptSha256===receipt,'AUTO_EXPANSION_READBACK_CHANGED');return;}
 const proof=await verify();need(proof.receiptSha256===receipt&&proof.paidCalls===0&&proof.noTrainingExport===true&&proof.archiveRows===proof.pages+2&&proof.simulations===39,'AUTO_EXPANSION_READBACK');
 const raw=json(proof);await db.query('INSERT INTO cj_segment_expansion_readbacks(plan_sha,id,receipt_sha,proof,proof_sha) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[PLAN_SHA,id,receipt,raw,sha(raw)]);
 const r=await db.query('SELECT trim(receipt_sha) AS receipt,trim(proof_sha) AS sha FROM cj_segment_expansion_readbacks WHERE plan_sha=$1 AND id=$2',[PLAN_SHA,id]);need(r.rowCount===1&&r.rows[0].receipt===receipt&&r.rows[0].sha===sha(raw),'AUTO_EXPANSION_READBACK_RACE');
}
async function verifyJob(db,j,state,verifyShort,verifyLong){
 need(state.status==='COMPLETED'&&hex(state.sha)&&sha(state.report)===state.sha,'AUTO_EXPANSION_COMPLETED_RECEIPT');
 const r=JSON.parse(state.report);need(r.archiveId===j.expectedArchiveId&&r.missionId===j.id&&r.planSha===PLAN_SHA&&hex(r.detailArchiveId),'AUTO_EXPANSION_ARCHIVE_ID');
 const proof={planSha:PLAN_SHA,missionId:j.id,receiptSha:state.sha,archiveId:j.expectedArchiveId,detailId:r.detailArchiveId,timeframe:j.timeframe},scope={symbol:j.symbol,timeframe:j.timeframe,segmentIndex:j.segmentIndex,bars:j.bars};
 await verifyOnce(db,j.id,state.sha,()=> (j.detailRoute==='LONG_V2'?verifyLong:verifyShort)(db,proof,scope));
}
function progress(admissions,states){
 const completed=admissions.filter(a=>a.jobs.every(j=>states.get(j.id)?.status==='COMPLETED'));
 return {completedPairs:6+completed.length,totalPairs:25,admittedPairs:admissions.length,completedSegments:admissions.reduce((n,a)=>n+a.jobs.filter(j=>states.get(j.id)?.status==='COMPLETED').length,0),excludedBars:completed.reduce((n,a)=>n+a.excludedBars,0),insufficientContextBars:completed.reduce((n,a)=>n+a.insufficient.reduce((s,x)=>s+x.bars,0),0),completed:completed.map(a=>a.pair)};
}
export async function runApprovedExpansionTick(pool,now,{env=process.env,completed=0,rss=()=>process.memoryUsage().rss,gate=completeAuditGate,manifestBuilder=buildAuditedSegmentManifest,prepare=prepareExpansion,execute=executeMission,verifyShort=verifyCompletedDailyPilot,verifyLong=verifyCompletedLongPilot}={}){
 const slot=missionSlot(now,completed);
 if(!slot)return result('AUTO_EXPANSION_NOT_IDLE_SLOT');
 if(!enabled(env))return result('AUTO_EXPANSION_DISABLED');
 if(!(await gate(pool)).complete)return result('AUTO_EXPANSION_AWAITING_AUDIT');
 if(rss()>=220*1048576)return result('AUTO_EXPANSION_PAUSED_MEMORY');
 const budget=storageBudget(env),size=async()=>Number((await pool.query('SELECT pg_database_size(current_database())::bigint AS bytes')).rows[0]?.bytes);
 if(storageState(await size(),budget).warning)return result('AUTO_EXPANSION_PAUSED_STORAGE');
 await init(pool);
 // Exact previous completed ETH receipt, no candle replay.
 await verifyOnce(pool,ETH_PROOF.missionId,ETH_PROOF.receiptSha,()=>verifyShort(pool,ETH_PROOF,{symbol:'ETHUSDT',timeframe:'1d',segmentIndex:0,bars:877}));
 let admissions=await readAdmissions(pool),jobs=admissions.flatMap(x=>x.jobs),states=await readStates(pool);
 need([...states.keys()].every(id=>jobs.some(j=>j.id===id)),'AUTO_EXPANSION_UNKNOWN_QUEUE_ROW');
 for(const j of jobs){const st=states.get(j.id);if(st?.status==='COMPLETED')await verifyJob(pool,j,st,verifyShort,verifyLong);else break;}
 if(jobs.some(j=>states.get(j.id)?.status==='BLOCKED'))return result('AUTO_EXPANSION_BLOCKED',progress(admissions,states));
 let next=jobs.find(j=>states.get(j.id)?.status!=='COMPLETED'),manifest=null;
 if(!next){
  if(admissions.length===SCOPE.length)return result('AUTO_EXPANSION_COMPLETE',progress(admissions,states));
  const pair=SCOPE[admissions.length];manifest=await manifestBuilder(pool,{...pair,env});
  if(manifest.status!=='AUDITED_SEGMENT_MANIFEST_VERIFIED')return result('AUTO_EXPANSION_ADMISSION_PAUSED',{pair,reason:manifest.status,...progress(admissions,states)});
  need(manifest.segments.length>0&&manifest.segments.length<=16,'AUTO_EXPANSION_SEGMENT_COUNT');
  const proposals=[];
  for(const [i,s] of manifest.segments.entries()){
   if(detailRoute(s.bars)==='INSUFFICIENT_CONTEXT')continue;
   const r=await prepare(pool,{...pair,segmentIndex:i,env,rss,manifestBuilder:async()=>manifest});
   if(r.status!=='EXPANSION_PROPOSAL_NOT_APPROVED')return result('AUTO_EXPANSION_ADMISSION_PAUSED',{pair,reason:r.code??r.status,...progress(admissions,states)});
   proposals.push(r);
  }
  const a=makeAdmission(pair,admissions.length,manifest,proposals);
  await storeAdmission(pool,a);admissions=[...admissions,a];jobs=admissions.flatMap(x=>x.jobs);next=a.jobs[0];
 }
 const plan={hash:PLAN_SHA,jobs,sequential:true};
 // Single existing queue, one shared slot/lease across every token and segment.
 await initializeMissionQueue(pool,plan);
 if(storageState(await size(),budget,estimateReservation(next.bars).planningReserveBytes).warning||rss()>=220*1048576)return result('AUTO_EXPANSION_PAUSED_CAPACITY',progress(admissions,states));
 const claimed=await claimMission(pool,plan,slot,next.id);
 if(!claimed)return result('AUTO_EXPANSION_NO_CLAIM',progress(admissions,states));
 let work;
 try{work=await execute(pool,claimed,env,manifest);}catch(e){work={status:/^[A-Z0-9_]+$/.test(e.message)?e.message:'AUTO_EXPANSION_EXECUTION_BLOCKED'};}
 const receipt=await finishMission(pool,plan,claimed,work);states=await readStates(pool);
 // Read back new archive pages on the following idle tick before advancing.
 return result('AUTO_EXPANSION_'+receipt.status,{...progress(admissions,states),pair:{symbol:claimed.symbol,timeframe:claimed.timeframe},segmentIndex:claimed.segmentIndex,bars:claimed.bars,receipt});
}
