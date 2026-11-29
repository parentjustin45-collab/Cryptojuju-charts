/* Promote exactly the two human-approved staged partial reports into the
 * canonical candle library. Keep original complete-window status BLOCKED.
 * No gap filling, no training, no implied full-window verification. */
import {createHash} from 'node:crypto';
import {stagePartial,VERSION as PARTIAL_VERSION} from './older-pepe-partial.mjs';
import {extensionWindows,VERSION as OLDER_VERSION} from './older-history-worker.mjs';
import {heldAnomalies,splitContiguous} from './historical-anomaly-registry.mjs';
import {VERIFIED_INTERVALS} from '../research-batch.mjs';
import {loadContiguousHistoricalWindow} from './historical-library.mjs';
import {loadHistoricalPeriod} from './historical-period.mjs';
import {storageState} from './storage-policy.mjs';
export const VERSION='CJ_OLDER_PEPE_PARTIAL_INTEGRATION_V1';
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(v,m)=>{if(!v)throw Error(m)};
const APPROVED=Object.freeze({'30m':'7ed3694d9ffaa8eca685eb8390beff8ec279ffd3020d88a64d6b69397637fcad','15m':'db8364cc27b02055862e15ef015b66523b120bf16209d747816e242ac07f85d3'});
const fields=['open','high','low','close','volume'];
export function replayApproved(raw,digest,j,holds){
 need(sha(raw)===digest&&APPROVED[j.timeframe]===digest,'PARTIAL_INTEGRATION_APPROVED_SHA');
 const r=JSON.parse(raw),step=VERIFIED_INTERVALS[j.timeframe];
 need(r.version===PARTIAL_VERSION&&r.id===sha(JSON.stringify([PARTIAL_VERSION,j.id]))&&r.window.id===j.id&&r.window.symbol===j.symbol&&r.window.timeframe===j.timeframe&&r.window.startMs===j.startMs&&r.window.endMs===j.endMs&&r.window.bars===j.bars&&j.symbol==='1000PEPEUSDT'&&j.bars===480&&r.noCanonicalWrites===true&&r.noBacktestEligibility===true&&r.noSyntheticBars===true,'PARTIAL_INTEGRATION_SCOPE');
 need(Array.isArray(r.rawReads)&&r.rawReads.length===2&&r.rawReads.every((a,i)=>Array.isArray(a)&&sha(JSON.stringify(a))===r.rawSha256[i]),'PARTIAL_INTEGRATION_RAW_SHA');
 need(r.holds.length===2&&holds.length===2&&JSON.stringify(holds)===JSON.stringify(r.holds),'PARTIAL_INTEGRATION_HOLDS_CHANGED');
 const p=stagePartial(j,...r.rawReads,holds);
 need(p.accepted.length===478&&p.excluded.length===2&&p.segments.length===2&&p.acceptedSha256===r.acceptedSha256&&JSON.stringify(p.accepted)===JSON.stringify(r.accepted)&&JSON.stringify(p.excluded)===JSON.stringify(r.excluded)&&JSON.stringify(p.corrections)===JSON.stringify(r.corrections)&&JSON.stringify(p.segments)===JSON.stringify(r.segments)&&p.excluded.every(x=>holds.some(h=>h.time===x.time)),'PARTIAL_INTEGRATION_REPLAY');
 const rows=p.accepted.map(c=>({open_ms:c.time,open:c.open,high:c.high,low:c.low,close:c.close,volume:c.volume,candle_sha256:sha(JSON.stringify([j.symbol,j.timeframe,c.time,...fields.map(k=>c[k])]))}));
 const segments=splitContiguous(p.accepted,step);
 return {r,p,rows,segments};
}
export async function runPepeIntegration(db,{env=process.env}={}){
 if(env.CJ_OLDER_PEPE_INTEGRATION_ENABLED!=='1')return {status:'PARTIAL_INTEGRATION_DISABLED'};
 if(process.memoryUsage().rss>280*1048576)return {status:'PAUSED_MEMORY'};
 const cap=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');if(storageState(Number(cap.rows[0]?.bytes),undefined,2000000).warning)return {status:'PAUSED_STORAGE'};
 await db.query("CREATE TABLE IF NOT EXISTS cj_older_pepe_integrations (window_id char(64) PRIMARY KEY,partial_id char(64) NOT NULL REFERENCES cj_older_pepe_partial(id),partial_sha256 char(64) NOT NULL,report text NOT NULL,report_sha256 char(64) NOT NULL,created_at timestamptz NOT NULL DEFAULT now())");
 const q=await db.query("SELECT trim(p.id) AS partial_id,p.report,trim(p.report_sha256) AS sha,trim(w.id) AS id,w.symbol,w.timeframe,w.start_ms,w.end_ms,w.bars FROM cj_older_pepe_partial p JOIN cj_older_history_windows w ON w.id=p.window_id LEFT JOIN cj_older_pepe_integrations i ON i.window_id=w.id WHERE p.status='VERIFIED_STAGED' AND w.protocol=$1 AND w.status='BLOCKED' AND i.window_id IS NULL ORDER BY w.priority",[OLDER_VERSION]);
 const plan=new Map(extensionWindows().map(j=>[j.id,j]));
 for(const x of q.rows){
  const j=plan.get(x.id);need(j&&j.symbol===x.symbol&&j.timeframe===x.timeframe&&j.startMs===Number(x.start_ms)&&j.endMs===Number(x.end_ms)&&j.bars===Number(x.bars),'PARTIAL_INTEGRATION_QUEUE_SCOPE');
  const c=await db.connect();
  try{
   await c.query('BEGIN');
   await c.query("SELECT pg_advisory_xact_lock(hashtext('CJ_HISTORICAL_LIBRARY_V1'))");
   const locked=await c.query("SELECT status FROM cj_older_history_windows WHERE id=$1 FOR UPDATE",[j.id]);need(locked.rows[0]?.status==='BLOCKED','PARTIAL_INTEGRATION_PARENT_STATUS');
   const prior=await c.query('SELECT window_id FROM cj_older_pepe_integrations WHERE window_id=$1',[j.id]);if(prior.rowCount){await c.query('ROLLBACK');continue;}
   const holds=await heldAnomalies(c,{exchange:'BITUNIX',symbol:j.symbol,timeframe:j.timeframe,startMs:j.startMs,endMs:j.endMs});
   const {r,p,rows,segments}=replayApproved(x.report,x.sha,j,holds);need(r.id===x.partial_id,'PARTIAL_INTEGRATION_ID');
   const size=await c.query('SELECT pg_database_size(current_database())::bigint AS bytes');need(!storageState(Number(size.rows[0]?.bytes),undefined,2000000).warning,'PARTIAL_INTEGRATION_CAPACITY');
   const ins=await c.query("INSERT INTO cj_historical_candles(symbol,timeframe,open_ms,open_price,high_price,low_price,close_price,volume,candle_sha256,original_source_sha256) SELECT $2,$3,v.open_ms,v.open,v.high,v.low,v.close,v.volume,v.candle_sha256,$4 FROM jsonb_to_recordset($1::jsonb) AS v(open_ms bigint,open double precision,high double precision,low double precision,close double precision,volume double precision,candle_sha256 text) ON CONFLICT(symbol,timeframe,open_ms) DO NOTHING RETURNING open_ms",[JSON.stringify(rows),j.symbol,j.timeframe,r.rawSha256[0]]);
   const got=await c.query("SELECT open_ms,open_price,high_price,low_price,close_price,volume,trim(candle_sha256) AS sha,trim(original_source_sha256) AS source FROM cj_historical_candles WHERE symbol=$1 AND timeframe=$2 AND open_ms>=$3 AND open_ms<$4 ORDER BY open_ms",[j.symbol,j.timeframe,j.startMs,j.endMs]);
   need(got.rowCount===478&&got.rows.every((v,i)=>Number(v.open_ms)===rows[i].open_ms&&v.sha===rows[i].candle_sha256&&v.source===r.rawSha256[0]&&sha(JSON.stringify([j.symbol,j.timeframe,Number(v.open_ms),...['open_price','high_price','low_price','close_price','volume'].map(k=>Number(v[k]))]))===v.sha),'PARTIAL_INTEGRATION_CANONICAL_READBACK');
   const receipts=[];
   for(let i=0;i<segments.length;i++){
    const s=p.segments[i],key='older-bitunix-partial|'+j.symbol+'|'+j.timeframe+'|'+s.startMs;
    await c.query("INSERT INTO cj_historical_source_receipts(source_key,symbol,timeframe,start_ms,end_ms,raw_sha256,derived_sha256,checked_bars,inserted_bars,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'VERIFIED_PARTIAL_TWO_LAYOUTS')",[key,j.symbol,j.timeframe,s.startMs,s.endMs,r.rawSha256[0],s.sha256,s.bars,ins.rows.filter(v=>Number(v.open_ms)>=s.startMs&&Number(v.open_ms)<s.endMs).length]);
    const rb=await c.query("SELECT trim(raw_sha256) AS raw,trim(derived_sha256) AS derived,checked_bars,status FROM cj_historical_source_receipts WHERE source_key=$1",[key]);need(rb.rowCount===1&&rb.rows[0].raw===r.rawSha256[0]&&rb.rows[0].derived===s.sha256&&Number(rb.rows[0].checked_bars)===s.bars&&rb.rows[0].status==='VERIFIED_PARTIAL_TWO_LAYOUTS','PARTIAL_INTEGRATION_RECEIPT');
    receipts.push({key,...s});
   }
   for(const s of p.segments){
    const a=await loadContiguousHistoricalWindow(c,{symbol:j.symbol,timeframe:j.timeframe,endMs:s.endMs,bars:s.bars});
    const b=await loadHistoricalPeriod(c,{symbol:j.symbol,timeframe:j.timeframe,startMs:s.startMs,endMs:s.endMs});
    need(a.candles.length===s.bars&&sha(JSON.stringify(a.candles))===s.sha256&&sha(JSON.stringify(b.candles))===s.sha256,'PARTIAL_INTEGRATION_REPLAY_SEGMENT');
   }
   for(const load of [()=>loadContiguousHistoricalWindow(c,{symbol:j.symbol,timeframe:j.timeframe,endMs:j.endMs,bars:j.bars}),()=>loadHistoricalPeriod(c,{symbol:j.symbol,timeframe:j.timeframe,startMs:j.startMs,endMs:j.endMs})]){
    let blocked=false;try{await load();}catch(e){blocked=e.message==='HISTORICAL_REPLAY_REGISTERED_ANOMALY_HOLD';}need(blocked,'PARTIAL_INTEGRATION_GAP_GUARD_FAILED');
   }
   // No complete-window receipt or status transition. The absent rows stay absent.
   const report={version:VERSION,windowId:j.id,timeframe:j.timeframe,partialId:r.id,partialSha256:x.sha,acceptedSha256:p.acceptedSha256,verifiedBars:478,insertedBars:ins.rowCount,excluded:p.excluded,receipts,parentStatus:'BLOCKED',reservedForIndependentEvaluation:true,segmentReadersVerified:true,fullWindowReplayBlockedByRegistry:true,fullWindowBacktestAllowed:false,noSyntheticBars:true,noTrading:true};
   const body=JSON.stringify(report),digest=sha(body);
   await c.query("INSERT INTO cj_older_pepe_integrations(window_id,partial_id,partial_sha256,report,report_sha256) VALUES($1,$2,$3,$4,$5)",[j.id,r.id,x.sha,body,digest]);
   const back=await c.query("SELECT report,trim(report_sha256) AS sha FROM cj_older_pepe_integrations WHERE window_id=$1",[j.id]);need(back.rowCount===1&&back.rows[0].sha===digest&&sha(back.rows[0].report)===digest,'PARTIAL_INTEGRATION_REPORT_READBACK');
   await c.query('COMMIT');return {status:'PEPE_PARTIAL_CANONICAL_VERIFIED',reportSha256:digest,...report};
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 }
 return {status:'PEPE_INTEGRATION_NO_NEW_WORK',noTrading:true};
}
