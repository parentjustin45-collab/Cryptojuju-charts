/* 6.6.4 pilot: continue an explicitly approved AI plan after its verified V2
 * first mission. One additional task per fresh observation, one per task,
 * maximum three missions total, no new LLM call or automatic plan approval. */
import {createHash} from 'node:crypto';
import {configuration,summarizeWorker,verifyShadow,verifyAdaptiveOutcome,VERSION as FIRST_VERSION} from './level6-foreman-dispatch.mjs';
import {dailyParent} from './level6-foreman-ai.mjs';
import {verifyObservation,verifyAi,simulateAdmission,VERSION as SHADOW_VERSION,POLICY} from './level6-foreman-dispatch-shadow.mjs';
import {resourceSample,resourcePressure} from './level6-foreman.mjs';
import {storageState} from './storage-policy.mjs';
import {runExpansionBatch,VERSION as EXPANSION} from './level6-expansion-worker.mjs';
import {runBinanceBatch,PROTOCOL as BINANCE} from './binance-library.mjs';
import {runAdaptiveResearch,DISPATCH_TIMEFRAMES} from './adaptive-research.mjs';
export const VERSION='CJ_L6_FOREMAN_SEQUENCE_V1';
const sha=x=>createHash('sha256').update(x).digest('hex'),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),need=(v,m)=>{if(!v)throw Error(m)};
const TASKS=Object.freeze({
 adaptive_research:{flag:'CJ_ADAPTIVE_RESEARCH_ENABLED',worker:runAdaptiveResearch},
 bitunix_expansion:{flag:'CJ_L6_EXPANSION_ENABLED',table:'cj_l6_expansion_windows',protocol:EXPANSION,worker:runExpansionBatch,items:'samples'},
 binance_collection:{flag:'CJ_BINANCE_ARCHIVES_ENABLED',table:'cj_binance_um_archive_queue',protocol:BINANCE,worker:runBinanceBatch,items:'results'}
});
export function verifiedPrior(row,aiSha,first=false){
 need(row&&hex(row.sha)&&sha(row.report)===row.sha&&hex(row.manifest_sha)&&sha(row.manifest)===row.manifest_sha,'SEQUENCE_PRIOR_SHA');
 const x=JSON.parse(row.report),m=JSON.parse(row.manifest),finished=new Date(row.finished_at).getTime();
 need(x.version===(first?FIRST_VERSION:VERSION)&&x.aiSha256===aiSha&&x.manifestSha256===row.manifest_sha&&m.aiSha256===aiSha&&Object.entries(m).every(([k,v])=>JSON.stringify(x[k])===JSON.stringify(v))&&row.status==='VERIFIED_ONE_UNIT'&&x.outcome?.status==='VERIFIED_ONE_UNIT'&&x.outcome.verifiedUnits===1&&x.workerInvoked===true&&x.executedTasks===1&&x.paidCalls===0&&x.noPaidCalls===true&&x.noTrading===true&&x.noPromotion===true&&Number.isFinite(finished),'SEQUENCE_PRIOR_POLICY');
 need(Object.hasOwn(TASKS,x.task),'SEQUENCE_TASK_SCOPE');
 if(x.task==='adaptive_research')need(x.outcome.holdoutUsed===false&&hex(x.outcome.reportSha256),'SEQUENCE_FIRST_SCOPE');
 else need(hex(x.outcome.sourceSha256)&&(first||x.outcome.receiptReadback===true),'SEQUENCE_COLLECTION_SCOPE');
 if(!first)need(x.ordinal===row.ordinal,'SEQUENCE_ORDINAL');
 return {task:x.task,sha:row.sha,finished,ordinal:first?1:x.ordinal,previousReportSha256:x.previousReportSha256??null};
}
export function chooseNext({ai,obs,prior,live,storage,env=process.env}){
 if(prior.length>=3)return {status:'SEQUENCE_COMPLETE'};
 if(!prior.length)return {status:'SEQUENCE_AWAITING_FIRST_MISSION'};
 const ordered=ai.plan.plan.map(x=>x.task);
 need(prior.every((x,i)=>x.ordinal===i+1&&ordered[i]===x.task)&&new Set(prior.map(x=>x.task)).size===prior.length,'SEQUENCE_ORDER');
 if(prior.length>=ordered.length)return {status:'SEQUENCE_COMPLETE'};
 const task=ordered[prior.length],spec=TASKS[task];
 if(!spec)return {status:'SEQUENCE_TASK_OUTSIDE_PILOT',task};
 if(env[spec.flag]!=='1')return {status:'SEQUENCE_WORKER_DISABLED',task};
 if(obs.sample.sampleMs<=prior.at(-1).finished)return {status:'SEQUENCE_AWAITING_FRESH_OBSERVATION',task};
 if(live.status!=='NORMAL'||obs.pressure.status!=='NORMAL'||obs.storage.warning||storage.warning||!Number.isFinite(live.rssBytes)||live.rssBytes>=POLICY.maxRssBytes)return {status:'SEQUENCE_RESOURCE_GUARD',task};
 const remaining={...ai,plan:{...ai.plan,plan:ai.plan.plan.slice(prior.length)}};
 const sim=simulateAdmission(obs,remaining,{rssBytes:live.rssBytes,storageWarning:storage.warning});
 if(sim.selected?.task!==task)return {status:'SEQUENCE_PRIORITY_NOT_READY',task};
 return {status:'ADMITTED',task,ordinal:prior.length+1,bounds:task==='adaptive_research'?{dispatchOnly:true,maxCases:1}:{limit:1,elapsedBudgetMs:45000},reevaluation:sim.decisions};
}
export async function runForemanSequence(db,{env=process.env,now=Date.now(),sample=resourceSample,workers={}}={}){
 const idle=status=>({status,executedTasks:0,paidCalls:0});
 if(env.CJ_L6_FOREMAN_SEQUENCE_ENABLED!=='1')return idle('SEQUENCE_LOCKED');
 const cfg=configuration(env);if(cfg.status!=='READY')return idle(cfg.status);
 const day=new Date(now).toISOString().slice(0,10);
 const a=await db.query("SELECT packet,result,trim(packet_sha256) AS packet_sha,trim(result_sha256) AS result_sha,trim(parent_id) AS parent_id,created_at FROM cj_llm_research_attempts WHERE channel='foreman' AND status='FOREMAN_RECOMMENDATION_ONLY' AND parent_id=$1 AND result_sha256=$2",[dailyParent(now),cfg.approvedSha]);
 if(a.rowCount!==1)return idle('SEQUENCE_AWAITING_APPROVED_CURRENT_PLAN');
 if(now-new Date(a.rows[0].created_at).getTime()>POLICY.maxAiAgeMs)return idle('SEQUENCE_PLAN_EXPIRED');
 const packet=JSON.parse(a.rows[0].packet),src=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_l6_foreman_observations WHERE report_sha256=$1',[packet.observationSha256]);
 need(src.rowCount===1,'SEQUENCE_ORIGINAL_OBSERVATION');const ai=verifyAi(a.rows[0],src.rows[0],now);
 const present=await db.query("SELECT to_regclass('public.cj_l6_foreman_dispatches') IS NOT NULL AS present");
 if(present.rows[0]?.present!==true)return idle('SEQUENCE_AWAITING_FIRST_MISSION');
 const first=await db.query("SELECT manifest,trim(manifest_sha256) AS manifest_sha,report,trim(report_sha256) AS sha,status,finished_at FROM cj_l6_foreman_dispatches WHERE ai_sha256=$1 AND utc_day=$2",[ai.sha,day]);
 if(first.rowCount!==1||first.rows[0].status!=='VERIFIED_ONE_UNIT')return idle('SEQUENCE_AWAITING_VERIFIED_FIRST_MISSION');
 const prior=[verifiedPrior(first.rows[0],ai.sha,true)];
 await db.query("CREATE TABLE IF NOT EXISTS cj_l6_foreman_sequence (ai_sha256 char(64) NOT NULL,utc_day date NOT NULL,ordinal integer NOT NULL CHECK(ordinal IN (2,3)),task text NOT NULL,manifest text NOT NULL,manifest_sha256 char(64) NOT NULL,status text NOT NULL,report text,report_sha256 char(64),created_at timestamptz NOT NULL DEFAULT now(),finished_at timestamptz,PRIMARY KEY(utc_day,ordinal),UNIQUE(ai_sha256,task))");
 const prev=await db.query("SELECT ordinal,manifest,trim(manifest_sha256) AS manifest_sha,report,trim(report_sha256) AS sha,status,finished_at FROM cj_l6_foreman_sequence WHERE ai_sha256=$1 AND utc_day=$2 ORDER BY ordinal",[ai.sha,day]);
 for(const row of prev.rows){if(row.status!=='VERIFIED_ONE_UNIT')return idle('SEQUENCE_STOPPED_PREVIOUS_UNVERIFIED');const p=verifiedPrior(row,ai.sha);need(p.ordinal===prior.length+1&&p.previousReportSha256===prior.at(-1).sha&&p.finished>=prior.at(-1).finished,'SEQUENCE_CHAIN');prior.push(p);}
 if(prior.length>=3||prior.length>=ai.plan.plan.length)return {...idle('SEQUENCE_COMPLETE'),verifiedMissions:prior.length};
 const q=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_l6_foreman_observations ORDER BY slot DESC LIMIT 1');
 if(!q.rowCount)return idle('SEQUENCE_AWAITING_OBSERVATION');
 const o=q.rows[0],obs=verifyObservation(o,now),sid=sha(JSON.stringify([SHADOW_VERSION,o.sha,ai.sha]));
 const sh=await db.query('SELECT report,trim(report_sha256) AS sha,created_at FROM cj_l6_foreman_dispatch_shadows WHERE id=$1',[sid]);
 if(sh.rowCount!==1)return idle('SEQUENCE_AWAITING_AI_SHADOW');
 verifyShadow(sh.rows[0],o,obs,ai,now);
 const cap=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes'),storage=storageState(Number(cap.rows[0]?.bytes));
 const current=await sample(),live={...resourcePressure(current,obs.sample),rssBytes:current.rssBytes};
 const decision=chooseNext({ai,obs,prior,live,storage,env});
 if(decision.status!=='ADMITTED')return {...decision,executedTasks:0,paidCalls:0};
 const {task,ordinal,bounds}=decision,spec=TASKS[task];
 const ready=task==='adaptive_research'?await db.query("SELECT 1 FROM cj_adaptive_research WHERE source='Bitunix' AND timeframe=ANY($1::text[]) AND attempts<3 AND (status='PENDING' OR (status IN ('RUNNING','RETRY') AND lease_until<=now())) LIMIT 1",[DISPATCH_TIMEFRAMES]):await db.query("SELECT 1 FROM "+spec.table+" WHERE protocol=$1 AND attempts<5 AND (status='PENDING' OR (status IN ('RUNNING','RETRY') AND lease_until<=now())) LIMIT 1",[spec.protocol]);
 if(!ready.rowCount)return {...idle('SEQUENCE_NO_LIVE_WORK'),task};
 const manifest={version:VERSION,aiSha256:ai.sha,utcDay:day,ordinal,task,bounds,previousReportSha256:prior.at(-1).sha,observationSha256:o.sha,shadowSha256:sh.rows[0].sha,reevaluation:decision.reevaluation,live,storage,noPaidCalls:true,noScheduleChanges:true,noPromotion:true,noTrading:true};
 const body=JSON.stringify(manifest),digest=sha(body);
 const claim=await db.query("INSERT INTO cj_l6_foreman_sequence(ai_sha256,utc_day,ordinal,task,manifest,manifest_sha256,status) VALUES($1,$2,$3,$4,$5,$6,'RESERVED') ON CONFLICT DO NOTHING RETURNING ordinal",[ai.sha,day,ordinal,task,body,digest]);
 if(!claim.rowCount)return idle('SEQUENCE_ALREADY_CLAIMED');
 let outcome,invoked=false;
 try{
  const check=await db.query("SELECT manifest,trim(manifest_sha256) AS sha,status FROM cj_l6_foreman_sequence WHERE utc_day=$1 AND ordinal=$2",[day,ordinal]);
  need(check.rowCount===1&&check.rows[0].status==='RESERVED'&&check.rows[0].sha===digest&&sha(check.rows[0].manifest)===digest,'SEQUENCE_MANIFEST_READBACK');
  invoked=true;const result=await (workers[task]??spec.worker)(db,bounds);outcome=summarizeWorker(task,result);
  if(outcome.verifiedUnits===1&&task==='adaptive_research')outcome=await verifyAdaptiveOutcome(db,outcome);
  else if(outcome.verifiedUnits===1){
   need(hex(outcome.sourceSha256)&&Number.isSafeInteger(outcome.bars)&&outcome.bars>0,'SEQUENCE_SOURCE_PROOF');
   const item=result[spec.items][0];
   const proof=task==='bitunix_expansion'?await db.query("SELECT 1 FROM cj_historical_source_receipts WHERE raw_sha256=$1 AND symbol=$2 AND timeframe=$3 AND checked_bars=$4 AND status='VERIFIED_TWO_READS' LIMIT 1",[outcome.sourceSha256,item.symbol,item.timeframe,outcome.bars]):await db.query("SELECT 1 FROM cj_binance_um_receipts WHERE archive_key=$1 AND zip_sha256=$2 AND bars=$3",[item.key,outcome.sourceSha256,outcome.bars]);
   need(proof.rowCount===1,'SEQUENCE_RECEIPT_READBACK');
   outcome={...outcome,receiptReadback:true,...(task==='bitunix_expansion'?{symbol:item.symbol,timeframe:item.timeframe}:{archiveKey:item.key})};
  }
 }catch{outcome={status:'SEQUENCE_UNCERTAIN_NO_RETRY',verifiedUnits:0};}
 const report={...manifest,manifestSha256:digest,outcome,workerInvoked:invoked,executedTasks:invoked?1:0,paidCalls:0};
 const raw=JSON.stringify(report),hash=sha(raw);
 const save=await db.query("UPDATE cj_l6_foreman_sequence SET status=$3,report=$4,report_sha256=$5,finished_at=now() WHERE utc_day=$1 AND ordinal=$2 AND status='RESERVED'",[day,ordinal,outcome.status,raw,hash]);need(save.rowCount===1,'SEQUENCE_SAVE');
 const back=await db.query("SELECT report,trim(report_sha256) AS sha FROM cj_l6_foreman_sequence WHERE utc_day=$1 AND ordinal=$2",[day,ordinal]);need(back.rowCount===1&&back.rows[0].sha===hash&&sha(back.rows[0].report)===hash,'SEQUENCE_REPORT_READBACK');
 return {status:'SEQUENCE_ATTEMPT_VERIFIED',reportSha256:hash,verifiedMissions:prior.length+(outcome.verifiedUnits===1?1:0),...report};
}
