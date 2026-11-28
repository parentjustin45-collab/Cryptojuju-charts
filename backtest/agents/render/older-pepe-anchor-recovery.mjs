/* One targeted recovery per diagnosed older PEPE window.
 * A new, independently verified context proof may reconcile a RETRY before
 * its scheduled next attempt. No counter resets, no acceptance relaxation. */
import {createHash,randomUUID} from 'node:crypto';
import {extensionWindows,readStoredWindow,VERSION as PROTOCOL,LAUNCH} from './older-history-worker.mjs';
import {VERSION as DIAG_VERSION} from './older-history-diagnostic.mjs';
import {fetchHourlyVerifiedWindow,canExtendAnchorChain} from '../hourly-bitunix-recovery.mjs';
import {fetchBitunixDataPilot} from '../bitunix-data-pilot.mjs';
import {makeBitunixFetchPage} from '../../bitunix-adapter.mjs';
import {VERIFIED_INTERVALS} from '../research-batch.mjs';
import {validateHistoricalSource,ingestVerifiedHistoricalSource} from './historical-library.mjs';
import {storageState} from './storage-policy.mjs';
const VERSION='CJ_OLDER_PEPE_ANCHOR_RECOVERY_V1',hash=x=>createHash('sha256').update(x).digest('hex'),need=(v,m)=>{if(!v)throw Error(m)};
export async function runPepeAnchorRecovery(db,{env=process.env,fetchWindow=fetchBitunixDataPilot,fetchPage=makeBitunixFetchPage({fetchImpl:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(10000),cache:'no-store',credentials:'omit'})})}={}){
 if(env.CJ_OLDER_PEPE_ANCHOR_RECOVERY_ENABLED!=='1')return {status:'PEPE_RECOVERY_DISABLED'};
 if(process.memoryUsage().rss>280*1048576)return {status:'PAUSED_MEMORY'};
 const cap=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');if(storageState(Number(cap.rows[0]?.bytes)).warning)return {status:'PAUSED_STORAGE'};
 await db.query("CREATE TABLE IF NOT EXISTS cj_older_pepe_recoveries (id char(64) PRIMARY KEY,window_id char(64) NOT NULL,diagnostic_sha256 char(64) NOT NULL,status text NOT NULL,report text,report_sha256 char(64),created_at timestamptz NOT NULL DEFAULT now())");
 const q=await db.query("SELECT trim(id) AS id,symbol,timeframe,start_ms,end_ms,bars,attempts,status,lease_until FROM cj_older_history_windows WHERE protocol=$1 AND symbol='1000PEPEUSDT' AND timeframe IN ('1h','30m','15m') AND status='RETRY' ORDER BY priority",[PROTOCOL]);
 const plan=new Map(extensionWindows().map(x=>[x.id,x]));
 for(const x of q.rows){
  const j=plan.get(x.id),step=VERIFIED_INTERVALS[x.timeframe];need(j&&j.symbol===x.symbol&&j.timeframe===x.timeframe&&j.startMs===Number(x.start_ms)&&j.endMs===Number(x.end_ms)&&j.bars===x.bars&&j.bars===480,'PEPE_RECOVERY_SCOPE');
  const diagId=hash(JSON.stringify([DIAG_VERSION,j.id]));
  const d=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_older_pepe_diagnostics WHERE id=$1',[diagId]);
  if(!d.rowCount)continue;
  need(hash(d.rows[0].report)===d.rows[0].sha,'PEPE_RECOVERY_DIAGNOSTIC_SHA');
  const diag=JSON.parse(d.rows[0].report);
  need(diag.version===DIAG_VERSION&&diag.window.id===j.id&&diag.noCanonicalWrites===true,'PEPE_RECOVERY_DIAGNOSTIC_SCOPE');
  const sel={timeframe:j.timeframe,closedBars:j.bars,historicalEndExclusiveMs:j.endMs};
  const f=diag.first;
  // Only the specifically identified anchor-chain failure warrants an early
  // recovery. Other diagnoses retain the normal queue/backoff.
  if(!canExtendAnchorChain({...f,requests:f.requests},sel,3)||diag.overlapChangedTimes.length||diag.alternate.rawCount!==f.rawCount)continue;
  const id=hash(JSON.stringify([VERSION,j.id]));
  const claim=await db.query("INSERT INTO cj_older_pepe_recoveries(id,window_id,diagnostic_sha256,status) VALUES($1,$2,$3,'PROBING') ON CONFLICT DO NOTHING RETURNING id",[id,j.id,d.rows[0].sha]);
  if(!claim.rowCount)continue;
  let result,token=null;
  try{
   const guarded=async opts=>{
    need(opts.symbol===j.symbol&&opts.timeframe===j.timeframe&&opts.closedBars===j.bars&&opts.historicalEndExclusiveMs===j.endMs&&j.startMs-opts.anchorBars*step>=Math.ceil(LAUNCH[j.symbol]/step)*step,'PEPE_RECOVERY_PRELISTING');
    const read=await fetchWindow({...opts,retries:0});
    if(opts.anchorBars===3)need(read.provenance.rawSha256===f.rawSha256,'PEPE_RECOVERY_ORIGINAL_RAW_CHANGED');
    return read;
   };
   const z=await fetchHourlyVerifiedWindow({symbol:j.symbol,timeframe:j.timeframe,closedBars:j.bars,historicalEndExclusiveMs:j.endMs,nowMs:Date.now(),fetchPage},{fetchWindow:guarded,allowAnchorChain:true});
   need(z.recovered&&z.anchorBars>3&&z.readback.status==='STABLE_TWO_READS','PEPE_RECOVERY_DOUBLE_READ_NOT_READY');
   const v=validateHistoricalSource(z.first,z.readback);
   need(v.startMs===j.startMs&&v.endMs===j.endMs&&v.rows.length===480,'PEPE_RECOVERY_WINDOW_CHANGED');
   // Take the normal queue lease only AFTER two fresh complete reads agree.
   token=randomUUID();
   const leased=await db.query("UPDATE cj_older_history_windows SET status='RUNNING',lease_token=$2,lease_until=now()+interval '15 minutes',updated_at=now() WHERE id=$1 AND status='RETRY' AND attempts=$3 RETURNING id",[j.id,token,x.attempts]);
   if(!leased.rowCount){token=null;throw Error('PEPE_RECOVERY_QUEUE_CHANGED');}
   const key='older-bitunix|'+j.symbol+'|'+j.timeframe+'|'+j.startMs;
   const saved=await ingestVerifiedHistoricalSource(db,{first:z.first,repeat:z.readback,sourceKey:key,archiveEvidence:true});
   const proof=await readStoredWindow(db,j,key);need(proof===v.rawSha,'PEPE_RECOVERY_READBACK_SHA');
   const done=await db.query("UPDATE cj_older_history_windows SET status='VERIFIED',source_sha256=$3,inserted_bars=$4,lease_token=NULL,lease_until=NULL,error=NULL,updated_at=now() WHERE id=$1 AND lease_token=$2 RETURNING id",[j.id,token,proof,saved.insertedBars]);
   need(done.rowCount===1,'PEPE_RECOVERY_LEASE_LOST');token=null;
   result={status:'PEPE_RECOVERY_VERIFIED',inserted:saved.insertedBars,checkedBars:480,anchorBars:z.anchorBars,rawSha256:proof,derivedSha256:v.derivedSha,overlapRawSha256:z.readback.overlapRawSha256First,normalized:z.first.quality.corrected,unresolved:z.first.quality.unresolved};
  }catch(e){
   const reason=/^[A-Z0-9_]+$/.test(e.message)?e.message:'PEPE_RECOVERY_UNCERTAIN';
   if(token)await db.query("UPDATE cj_older_history_windows SET status='RETRY',lease_token=NULL,lease_until=$3,updated_at=now() WHERE id=$1 AND lease_token=$2",[j.id,token,x.lease_until]);
   result={status:'PEPE_RECOVERY_BLOCKED',reason,inserted:0};
  }
  const report={version:VERSION,id,window:j,diagnosticSha256:d.rows[0].sha,attemptsBefore:x.attempts,noRetryReset:true,noTrading:true,...result};
  const raw=JSON.stringify(report),digest=hash(raw);
  await db.query("UPDATE cj_older_pepe_recoveries SET status=$2,report=$3,report_sha256=$4 WHERE id=$1 AND status='PROBING'",[id,result.status,raw,digest]);
  const back=await db.query('SELECT report,trim(report_sha256) AS sha FROM cj_older_pepe_recoveries WHERE id=$1',[id]);need(back.rowCount===1&&back.rows[0].sha===digest&&hash(back.rows[0].report)===digest,'PEPE_RECOVERY_AUDIT_READBACK');
  const counts=await db.query("SELECT status,count(*)::int AS windows,coalesce(sum(bars),0)::int AS bars FROM cj_older_history_windows WHERE protocol=$1 GROUP BY status",[PROTOCOL]);
  return {...report,reportSha256:digest,verifiedBars:counts.rows.find(r=>r.status==='VERIFIED')?.bars??0,targetBars:123517,counts:counts.rows};
 }
 return {status:'PEPE_RECOVERY_NO_ELIGIBLE_DIAGNOSED_CHAIN',unresolved:q.rowCount};
}
