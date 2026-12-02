/* One fixed validation per idle slot, frozen before evaluation. Reports are
 * isolated from LLM memory, adaptive queues and promotion. */
import {gunzipSync} from 'node:zlib';
import {readFile} from 'node:fs/promises';
import {historicalTargetFor,loadHistoricalPeriod} from './historical-period.mjs';
import {extensionWindows,readStoredWindow,VERSION as OLDER_VERSION} from './older-history-worker.mjs';
import {loadMatchedBinanceDaily} from './level6-cross-exchange.mjs';
import {VERSION as CONFLUENCE_VERSION,studyConfluence} from './level6-confluence.mjs';
import {verifiedParent} from './adaptive-research.mjs';
import {experimentChannel,RULES} from './autonomous-rule-candidates.mjs';
import {VERSION,freezeSpec,evaluateFrozen,sha} from './level6-validation.mjs';
import {storageState} from './storage-policy.mjs';
import {inspectValidationReceipt,classifyValidationReceipt} from './validation-readback-diagnostic.mjs';
const need=(v,m)=>{if(!v)throw Error(m)},same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const engineSha=sha(JSON.stringify(await Promise.all(['level6-validation.mjs','level6-confluence.mjs','autonomous-rule-candidates.mjs','historical-single-change-experiments.mjs','state-pivot-observer.mjs','../../vector-ait-v1.mjs','../../momentum-fusion-v1.mjs','../../speed-candle-v3.mjs','../cj-cipher-wavetrend-v1.mjs','../frank-test-v22-research.mjs'].map(async p=>sha(await readFile(new URL(p,import.meta.url)))))));
const con=(symbol,timeframe,trainingSha,dataset='historical_holdout')=>({kind:'confluence',symbol,timeframe,trainingSha,dataset,candidate:'quorum3',baseline:'union'});
export const CASES=Object.freeze([
 con('BTCUSDT','1d','2ab57e2a9bd7909f4cee7305dcc857b7f73c2881604a03525f19f7170a999832'),
 {kind:'indicator',symbol:'1000PEPEUSDT',timeframe:'4h',channel:'cipher',trainingSha:'7c05d243db8567273cef7eb41c1a0a81a60a5cd0b0cab853d04faf59dbe0aa6f',dataset:'historical_holdout',threshold:RULES.cipher.anchor},
 con('BTCUSDT','4h','3b8a73495e74931f55096ff36f95bd40b0f56af6fb863f805ab07074f08361b0','older_reserved'),
 con('BTCUSDT','1d','2ab57e2a9bd7909f4cee7305dcc857b7f73c2881604a03525f19f7170a999832','binance_transfer'),
 con('ETHUSDT','1d','f55cc8e11ff194ee7c4fb0288a50a8ccec0615643b9ff190cca4e5273f562e98'),
 con('SOLUSDT','1d','90209d88a9acc3c32df8d6f0787d2a5f8e44e53a7819c2bf9a65d4943c9fdb14'),
 con('1000PEPEUSDT','1d','d3b1007ef216a5fbf02f18a7d3848b29b032ec2c348728adadb01e4ff66c0318'),
 con('BTCUSDT','4h','3b8a73495e74931f55096ff36f95bd40b0f56af6fb863f805ab07074f08361b0')
]);
async function loadTraining(db,c){
 const {symbol,timeframe}=c,target=historicalTargetFor(symbol,timeframe);
 const b=await db.query("SELECT report_gzip,raw_bytes,trim(report_sha256) AS sha,trim(source_sequence_sha256) AS source_sha FROM cj_multiyear_replay_reports WHERE symbol=$1 AND timeframe=$2 AND period_start_ms=$3 AND period_end_ms=$4 AND engine_version=$5",[symbol,timeframe,target.startMs,target.endMs,'CJ_FIVE_INDICATOR_TWO_YEAR_REPLAY_V1_20261124']);
 need(b.rowCount===1,'VALIDATION_BASELINE_REQUIRED');const row=b.rows[0],raw=gunzipSync(row.report_gzip,{maxOutputLength:16*1024*1024});
 need(raw.length===Number(row.raw_bytes)&&sha(raw)===row.sha,'VALIDATION_BASELINE_SHA');const archive=JSON.parse(raw);
 need(archive.sourceSequenceSha256===row.source_sha,'VALIDATION_ARCHIVE_SOURCE');
 let training;
 if(c.kind==='confluence'){
  const q=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_l6_confluence_reports WHERE id=$1',[CONFLUENCE_VERSION+'|'+symbol+'|'+timeframe]);
  need(q.rowCount===1&&q.rows[0].sha===c.trainingSha&&sha(q.rows[0].report)===c.trainingSha,'VALIDATION_TRAINING_SHA');
  training=JSON.parse(q.rows[0].report);need(training.version===CONFLUENCE_VERSION&&training.symbol===symbol&&training.timeframe===timeframe&&training.baselineSha===row.sha&&training.sourceSha256===row.source_sha&&training.noPromotion===true&&training.holdoutUsed===false,'VALIDATION_TRAINING_SCOPE');
 }else{
  const q=await db.query("SELECT trim(id) AS id,report,trim(report_sha256) AS report_sha256 FROM cj_autonomous_experiments WHERE report_sha256=$1 AND status='COMPLETED'",[c.trainingSha]);
  need(q.rowCount===1,'VALIDATION_PARENT_REQUIRED');const p=verifiedParent(q.rows[0]);training=p.e;
  need(training.symbol===symbol&&training.timeframe===timeframe&&training.channel===c.channel&&training.review.status==='REVIEW_CANDIDATE_ONLY'&&training.sourceSha256===row.source_sha&&training.baselineReportSha256===row.sha,'VALIDATION_PARENT_SCOPE');
 }
 return {archive,target,training,sourceSha:row.source_sha,baselineSha:row.sha};
}
async function loadOlder(db,c){
 const jobs=extensionWindows().filter(j=>j.symbol===c.symbol&&j.timeframe===c.timeframe);
 need(jobs.length&&jobs.every((j,i)=>i===0||jobs[i-1].endMs===j.startMs),'VALIDATION_OLDER_PLAN');
 const rows=await db.query("SELECT trim(id) AS id,trim(source_sha256) AS sha FROM cj_older_history_windows WHERE protocol=$1 AND status='VERIFIED' AND id=ANY($2::bpchar[])",[OLDER_VERSION,jobs.map(j=>j.id)]);
 if(rows.rowCount!==jobs.length)return null;
 const proofs=new Map(rows.rows.map(r=>[r.id,r.sha]));
 for(const j of jobs){const proof=await readStoredWindow(db,j,'older-bitunix|'+j.symbol+'|'+j.timeframe+'|'+j.startMs);need(proof&&proof===proofs.get(j.id),'VALIDATION_OLDER_PROOF');}
 return loadHistoricalPeriod(db,{symbol:c.symbol,timeframe:c.timeframe,startMs:jobs[0].startMs,endMs:jobs.at(-1).endMs});
}
export async function runValidationPilot(db){
 if(process.memoryUsage().rss>280*1024*1024)return {status:'PAUSED_MEMORY',paidCalls:0};
 const cap=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');if(storageState(Number(cap.rows[0]?.bytes)).warning)return {status:'PAUSED_STORAGE',paidCalls:0};
 await db.query("CREATE TABLE IF NOT EXISTS cj_l6_validation_freezes (id text PRIMARY KEY,manifest text NOT NULL,manifest_sha256 char(64) NOT NULL,created_at timestamptz NOT NULL DEFAULT now())");
 await db.query("CREATE TABLE IF NOT EXISTS cj_l6_validation_reports (id text PRIMARY KEY REFERENCES cj_l6_validation_freezes(id),report text NOT NULL,report_sha256 char(64) NOT NULL,created_at timestamptz NOT NULL DEFAULT now())");
 const lock=await db.connect();
 try{
  const acquired=await lock.query("SELECT pg_try_advisory_lock(650065) AS ok");if(!acquired.rows[0]?.ok)return {status:'VALIDATION_BUSY',paidCalls:0};
  let archivedReceipts=0,currentReceipts=0;
  for(const c of CASES){
   const key=VERSION+'|'+c.kind+'|'+c.symbol+'|'+c.timeframe+'|'+c.dataset;
   const prior=await lock.query('SELECT r.report,trim(r.report_sha256) AS sha,f.manifest,trim(f.manifest_sha256) AS manifest_sha FROM cj_l6_validation_reports r JOIN cj_l6_validation_freezes f USING(id) WHERE r.id=$1',[key]);
   if(prior.rowCount){
    const p=prior.rows[0],checks=classifyValidationReceipt(key,p,engineSha);
    if(!checks.accepted){
     // Diagnose every archived receipt using SELECT only. Never evaluate or repair.
     const audit=await lock.query('SELECT r.id,r.report,trim(r.report_sha256) AS sha,f.manifest,trim(f.manifest_sha256) AS manifest_sha FROM cj_l6_validation_reports r JOIN cj_l6_validation_freezes f USING(id) ORDER BY r.id');
     const expected=new Set(CASES.map(c=>VERSION+'|'+c.kind+'|'+c.symbol+'|'+c.timeframe+'|'+c.dataset));
     const receipts=audit.rows.filter(row=>expected.has(row.id)).map(row=>({caseId:row.id,...inspectValidationReceipt(row,engineSha)}));
     console.log('CJ_L6_VALIDATION_READBACK_DIAGNOSTIC '+JSON.stringify({failedCase:key,expectedCases:CASES.length,observedCases:receipts.length,engineSha,receipts,noWrites:true,noRetuning:true,paidCalls:0}));
     throw Error('VALIDATION_READBACK');
    }
    if(checks.mode==='EXACT_ARCHIVED_ENGINE_RECEIPT')archivedReceipts++;else currentReceipts++;
    continue;
   }
   const {archive,target,training,sourceSha,baselineSha}=await loadTraining(lock,c);
   const frozen=freezeSpec({...c,sourceSha,baselineSha,engineSha,priceStep:archive.priceStep,trainingStart:target.startMs,trainingEndExclusive:archive.holdoutStartTime,evaluationScope:c.dataset==='older_reserved'?'complete verified listing-adjusted extension before training':c.dataset==='binance_transfer'?'matched Binance last 30 percent using Bitunix research tick':'same Bitunix final 30 percent; original descriptive outcomes previously computed'});
   const manifest=JSON.stringify(frozen),digest=sha(manifest);
   await lock.query('INSERT INTO cj_l6_validation_freezes(id,manifest,manifest_sha256) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[key,manifest,digest]);
   const check=await lock.query('SELECT manifest,trim(manifest_sha256) AS sha FROM cj_l6_validation_freezes WHERE id=$1',[key]);need(check.rowCount===1&&check.rows[0].sha===digest&&check.rows[0].manifest===manifest,'VALIDATION_FREEZE_IMMUTABLE');
   // Reproduce training report only after the rule has been frozen, then evaluate once.
   const train=await loadHistoricalPeriod(lock,{symbol:c.symbol,timeframe:c.timeframe,...target});
   need(train.sequenceSha256===sourceSha&&archive.holdoutStartTime===train.candles[Math.floor(train.barCount*.7)].time,'VALIDATION_SOURCE_BOUNDARY');
   const split=Math.floor(train.barCount*.7);
   if(c.kind==='confluence'){const replay=studyConfluence(train.candles.slice(0,split),archive);for(const [k,v] of Object.entries(replay))need(same(v,training[k]),'VALIDATION_TRAIN_REPLAY_'+k);}
   else need(same(experimentChannel(c.channel,train.candles,archive,c.threshold),training.experiment),'VALIDATION_TRAIN_REPLAY');
   let source=train,start=split;
   if(c.dataset==='older_reserved'){source=await loadOlder(lock,c);if(!source)return {status:'AWAITING_OLDER_VERIFIED',symbol:c.symbol,timeframe:c.timeframe,paidCalls:0};start=0;need(source.historyWindow.endTime<=target.startMs,'VALIDATION_OLDER_OVERLAP');}
   if(c.dataset==='binance_transfer'){source=await loadMatchedBinanceDaily(lock,{symbol:c.symbol,startMs:target.startMs,endMs:target.endMs});if(source.status==='AWAITING_BINANCE_ARCHIVES')return {status:'AWAITING_BINANCE_VERIFIED',symbol:c.symbol,paidCalls:0};need(source.sequenceSha256!==sourceSha&&source.barCount===train.barCount&&source.candles[split].time===archive.holdoutStartTime,'VALIDATION_BINANCE_SCOPE');}
   if(process.memoryUsage().rss>320*1024*1024)return {status:'PAUSED_MEMORY_AFTER_LOAD',paidCalls:0};
   const evalResult=evaluateFrozen(source.candles,start,source.barCount,frozen);
   const report={version:VERSION,...c,source:source.market.exchange,evaluationSourceSha:source.sequenceSha256,trainingSourceSha:sourceSha,manifestSha:digest,priceStepPolicy:c.dataset==='binance_transfer'?'COMMON_BITUNIX_RESEARCH_STEP_NOT_NATIVE':'ARCHIVED_BITUNIX_STEP',dataExposure:c.dataset==='older_reserved'?'RESERVED_OLDER_BACKWARD_IN_TIME_NOT_PROSPECTIVE':'DESCRIPTIVE_ORIGINAL_RESULTS_PREVIOUSLY_AVAILABLE_NOT_PRISTINE',...evalResult};
   const body=JSON.stringify(report),hash=sha(body);need(Buffer.byteLength(body)<1000000,'VALIDATION_REPORT_LIMIT');
   await lock.query('BEGIN');
   try{
    const z=await lock.query('SELECT pg_database_size(current_database())::bigint AS bytes');need(!storageState(Number(z.rows[0]?.bytes),undefined,Buffer.byteLength(body)).warning,'CAPACITY_GUARD');
    await lock.query('INSERT INTO cj_l6_validation_reports(id,report,report_sha256) VALUES($1,$2,$3)',[key,body,hash]);
    const saved=await lock.query('SELECT report,trim(report_sha256) AS sha FROM cj_l6_validation_reports WHERE id=$1',[key]);need(saved.rowCount===1&&saved.rows[0].sha===hash&&sha(saved.rows[0].report)===hash,'VALIDATION_REPORT_READBACK');
    await lock.query('COMMIT');
   }catch(e){await lock.query('ROLLBACK');throw e;}
   return {status:'FROZEN_VALIDATION_VERIFIED',symbol:c.symbol,timeframe:c.timeframe,dataset:c.dataset,kind:c.kind,channel:c.channel??null,freezeId:frozen.id,reportSha256:hash,decision:report.decision,baseline:report.baseline,candidate:report.candidate,foldWins:report.foldWins,evaluationBars:report.evaluationBars,regimes:report.regimes,dataExposure:report.dataExposure,independentProspective:false,noRetuning:true,noPromotion:true,noTrading:true,paidCalls:0};
  }
  return {status:'FROZEN_VALIDATION_PILOTS_COMPLETE',cases:CASES.length,archivedReceipts,currentReceipts,archivedOnly:archivedReceipts>0,noReplay:true,noPromotion:true,paidCalls:0};
 }finally{try{await lock.query('SELECT pg_advisory_unlock(650065)')}finally{lock.release()}}
}
