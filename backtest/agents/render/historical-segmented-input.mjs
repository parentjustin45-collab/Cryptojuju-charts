/* Historical segmented replay foundation. Read-only, frozen audited scope.
 * Never manufacture a candle or join across a registered gap. No LLM/trading.
 * Each audit unit is rehashed against its stored sequence before use.
 * Segment descriptors are not yet indicator performance reports. */
import {createHash} from 'node:crypto';
import {auditPlan,verifyAuditRows,VERSION as AUDIT} from './historical-integrity-audit.mjs';
import {heldAnomalies} from './historical-anomaly-registry.mjs';
import {VERIFIED_INTERVALS} from '../research-batch.mjs';
export const VERSION='CJ_HISTORICAL_SEGMENTED_INPUT_V1';
const sha=x=>createHash('sha256').update(x).digest('hex'),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),need=(x,m)=>{if(!x)throw Error(m)};
const scope=u=>u.kind==='BINANCE'?'BINANCE_UM':'BITUNIX';
export function marketPlan(exchange,symbol,timeframe,plan=auditPlan()){
 need(['BINANCE_UM','BITUNIX'].includes(exchange)&&VERIFIED_INTERVALS[timeframe],'SEGMENT_MARKET_SCOPE');
 const units=plan.filter(u=>scope(u)===exchange&&u.job.symbol===symbol&&u.job.timeframe===timeframe).sort((a,b)=>a.job.startMs-b.job.startMs);
 need(units.length>0,'SEGMENT_MARKET_NOT_IN_FROZEN_AUDIT');
 const step=VERIFIED_INTERVALS[timeframe];
 for(const [i,u] of units.entries()){
  need(u.job.startMs%step===0&&u.job.endMs%step===0&&u.job.endMs-u.job.startMs===u.bars*step&&(!i||units[i-1].job.endMs===u.job.startMs),'SEGMENT_AUDIT_PLAN_DISCONTINUITY');
 }
 return {exchange,symbol,timeframe,step,units,startMs:units[0].job.startMs,endMs:units.at(-1).job.endMs,targetBars:units.reduce((n,u)=>n+u.bars,0)};
}
export function validateAuditReceipt(u,row,planHash){
 need(row&&row.status==='VERIFIED'&&hex(row.sha)&&sha(row.report)===row.sha,'SEGMENT_AUDIT_RECEIPT_SHA_OR_STATUS');
 const r=JSON.parse(row.report);
 need(r.version===AUDIT&&r.planHash===planHash&&r.id===u.id&&r.kind===u.kind&&r.key===u.key&&r.status==='VERIFIED'&&r.targetBars===u.bars&&Number.isSafeInteger(r.verifiedBars)&&r.verifiedBars>=0&&Number.isSafeInteger(r.excludedBars)&&r.excludedBars>=0&&r.verifiedBars+r.excludedBars===u.bars&&hex(r.sequenceSha256),'SEGMENT_AUDIT_RECEIPT_SCOPE');
 need(u.kind==='BINANCE'?r.sourceReplay===true&&r.excludedBars===0:r.sourceReceiptCoverage===true&&(!r.excludedBars||r.partialReplay===true),'SEGMENT_AUDIT_PROVENANCE');
 return r;
}
export function checkedUnit(u,receipt,rows,holds){
 need(holds.length===receipt.excludedBars&&holds.every(h=>hex(h.id)&&h.status==='HOLD_MANUAL_REVIEW'),'SEGMENT_HOLD_SCOPE');
 if(u.kind==='BINANCE')need(rows.every(r=>r.archive_key===u.job.key),'SEGMENT_ARCHIVE_OWNER');
 const v=verifyAuditRows(rows,{...u.job,exchange:scope(u)},null,holds);
 need(v.sequenceSha256===receipt.sequenceSha256&&v.verifiedBars===receipt.verifiedBars&&v.excludedBars===receipt.excludedBars,'SEGMENT_AUDIT_SEQUENCE_CHANGED');
 return rows;
}
export function segmentAccumulator(market){
 let next=market.startMs,current=null,hash=null,verifiedBars=0,excludedBars=0,segments=[],gaps=[];
 const finish=()=>{if(current){segments.push({...current,sequenceSha256:hash.digest('hex')});current=null;hash=null;}};
 return {
  accept(u,rows,holds){
   need(u.job.startMs===next,'SEGMENT_UNIT_ORDER');
   const held=new Map(holds.map(h=>[h.time,h]));let i=0;
   while(next<u.job.endMs){
    const h=held.get(next);
    if(h){finish();gaps.push({time:next,anomalyId:h.id});excludedBars++;}
    else{
     const r=rows[i++];need(r&&Number(r.open_ms)===next&&hex(r.fingerprint),'SEGMENT_ROW_SEQUENCE');
     if(!current){current={startMs:next,endMs:next,bars:0};hash=createHash('sha256');}
     hash.update(r.fingerprint+'\n');current.bars++;current.endMs=next+market.step;verifiedBars++;
    }
    next+=market.step;
   }
   need(i===rows.length,'SEGMENT_UNIT_COUNT');
  },
  finish(){finish();need(next===market.endMs&&verifiedBars+excludedBars===market.targetBars,'SEGMENT_COVERAGE');return {segments,gaps,verifiedBars,excludedBars};}
 };
}
export async function buildAuditedSegmentManifest(db,{exchange,symbol,timeframe,env=process.env}={}){
 if(env.CJ_HISTORICAL_SEGMENTED_INPUT_ENABLED!=='1')return {status:'SEGMENT_INPUT_DISABLED',noTrading:true};
 const plan=auditPlan(),planHash=sha(JSON.stringify(plan)),market=marketPlan(exchange,symbol,timeframe,plan);
 // Global frozen audit gate: exact plan and each unit verified; no partial launch.
 const gate=await completeAuditGate(db,plan,planHash);
 if(!gate.complete)return {status:'SEGMENT_AWAITING_COMPLETE_AUDIT',verifiedUnits:gate.verifiedUnits,targetUnits:gate.targetUnits,noTrading:true};
 const acc=segmentAccumulator(market),auditReceipts=[];
 for(const u of market.units){
  if(process.memoryUsage().rss>=280*1048576)return {status:'SEGMENT_PAUSED_MEMORY',noTrading:true};
  const a=await db.query("SELECT status,report,trim(report_sha256) AS sha FROM cj_historical_integrity_audit WHERE id=$1 AND protocol=$2 AND plan_sha256=$3",[u.id,AUDIT,planHash]);
  need(a.rowCount===1,'SEGMENT_AUDIT_RECEIPT_MISSING');const receipt=validateAuditReceipt(u,a.rows[0],planHash);
  const j=u.job,holds=await heldAnomalies(db,{exchange,...j});
  const table=exchange==='BINANCE_UM'?'cj_binance_um_candles':'cj_historical_candles';
  const q=await db.query("SELECT open_ms,open_price,high_price,low_price,close_price,volume,trim(candle_sha256) AS fingerprint"+(exchange==='BINANCE_UM'?",archive_key":"")+" FROM "+table+" WHERE symbol=$1 AND timeframe=$2 AND open_ms>=$3 AND open_ms<$4 ORDER BY open_ms LIMIT $5",[symbol,timeframe,j.startMs,j.endMs,u.bars+1]);
  checkedUnit(u,receipt,q.rows,holds);acc.accept(u,q.rows,holds);auditReceipts.push({id:u.id,sha:a.rows[0].sha});
 }
 const result={protocol:VERSION,status:'AUDITED_SEGMENT_MANIFEST_VERIFIED',exchange,symbol,timeframe,intervalMs:market.step,startMs:market.startMs,endMs:market.endMs,targetBars:market.targetBars,auditPlanSha256:planHash,auditReceipts,...acc.finish(),bitunixRawFullReplay:false,noSyntheticBars:true,noCrossGapReplay:true,noTrading:true,noPromotion:true};
 return {...result,manifestSha256:sha(JSON.stringify(result))};
}

// Shared frozen audit gate for all segmented entry points.
export async function completeAuditGate(db,plan=auditPlan(),planHash=sha(JSON.stringify(plan))){
 const gate=await db.query("SELECT trim(id) AS id,status FROM cj_historical_integrity_audit WHERE protocol=$1 AND plan_sha256=$2",[AUDIT,planHash]);
 const ids=new Set(gate.rows.filter(r=>r.status==='VERIFIED').map(r=>r.id));
 return {complete:gate.rows.length===plan.length&&ids.size===plan.length&&plan.every(u=>ids.has(u.id)),verifiedUnits:ids.size,targetUnits:plan.length,planHash};
}
