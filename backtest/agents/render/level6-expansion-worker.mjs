/* Level 6.1 collector. Explicitly separate queue; canonical Bitunix candles.
 * All new markets pass live admission, double-read and immutable readback.
 * No changes to original research cohort, no trading, no automatic promotion.
 */
import {createHash,randomUUID} from 'node:crypto';
import {COHORT3_VERSION,COHORT3_TARGET,cohort3Windows,runCohort3Preflight} from './bitunix-cohort3-plan.mjs';
import {runExpansionPreflight,CANDIDATES,RANGE,OLDER_EXPANSION_RANGE,EXPANSION_LISTING_MS,olderExpansionAllowed} from './level6-expansion-plan.mjs';
import {VERIFIED_INTERVALS} from '../research-batch.mjs';
import {fetchHourlyVerifiedWindow} from '../hourly-bitunix-recovery.mjs';
import {fetchBitunixDataPilot} from '../bitunix-data-pilot.mjs';
import {makeBitunixFetchPage} from '../../bitunix-adapter.mjs';
import {initializeHistoricalLibrary,ingestVerifiedHistoricalSource,validateHistoricalSource} from './historical-library.mjs';
import {readStoredWindow} from './older-history-worker.mjs';
import {storageState} from './storage-policy.mjs';
export const VERSION='CJ_LEVEL6_EXPANSION_V1';
export const DOGE_REPAIR_ID='fb006ec12f7e9322896d8e8a6280baad770dd2ffefa843e6f9f56b90318b92e8';
export const DOGE_REPAIR_SHA='a2235c578d5324c238ecd9c1949e1509badf06ccf11ade8debad33ffc6174026';
export function isApprovedDogeRepair(j){return j?.id===DOGE_REPAIR_ID&&j.symbol==='DOGEUSDT'&&j.timeframe==='30m'&&j.startMs===1735862400000&&j.endMs===1736726400000&&j.bars===480;}
// Exact two read-only verified Bitunix candidates from CI 47068528355.
export const AVAX_15M_REGULAR_PROOF=Object.freeze({
  "id": "c7b18ce8d25153cb2f73f33283a8355bc93f9df8be91d03816653582f8d8ed2f",
  "symbol": "AVAXUSDT",
  "timeframe": "15m",
  "startMs": 1750982400000,
  "endMs": 1751414400000,
  "bars": 480,
  "launchMs": 1719403200000,
  "priority": 1237,
  "older": false,
  "anchorChain": true,
  "anchorBars": 4,
  "rawSha": "2cb820c215fd933f9227c57a9a9aef7a28d571d86262effbccbf39b8b729918c",
  "derivedSha": "f0e4523473ac3277d3ad46865799d3a125cc7d407267c385468d7420c4c03721"
});
export const AVAX_15M_OLDER_PROOF=Object.freeze({
  "id": "2a6ddef86fa8714264bd473a3af2394a033edd156ad8364ce2cc8c17017cddfc",
  "symbol": "AVAXUSDT",
  "timeframe": "15m",
  "startMs": 1720701900000,
  "endMs": 1721133900000,
  "bars": 480,
  "launchMs": 1719403200000,
  "priority": 262,
  "older": true,
  "anchorChain": true,
  "anchorBars": 5,
  "rawSha": "2fe096bd3833d3c70122fc3915ceffd59eb3cdec831e9e121ddfdbbebd0e7166",
  "derivedSha": "f01215be55f5c038172d58e8fadcdc7be025af89d58ac7d4a212ac74e3190899"
});
export const ADA_15M_OLDER_PROOF=Object.freeze({
  "id": "c8a74d033e650b74017fd0a7383aa69857ea35d8190272aae87c6efa277da67f",
  "symbol": "ADAUSDT",
  "timeframe": "15m",
  "startMs": 1725453900000,
  "endMs": 1725885900000,
  "bars": 480,
  "launchMs": 1719403200000,
  "priority": 242,
  "older": true,
  "rawSha": "f817e91519c84f9031f20ee7f02678c7029a524df927e0c2b498c492508de790",
  "derivedSha": "9bf33165bf3b11137317d2d9791adb8ff77bec58e287afcc262ae43eb29edbf1",
  "anchorBars": 3
});
export const XRP_15M_OLDER_PROOF=Object.freeze({
  "id": "638bed2b231263692481c53425584509d72ca71ce7ca7718d34630cad04dc0cc",
  "symbol": "XRPUSDT",
  "timeframe": "15m",
  "startMs": 1731501900000,
  "endMs": 1731933900000,
  "bars": 480,
  "launchMs": 1719403200000,
  "priority": 194,
  "older": true,
  "rawSha": "1e92010fc8b09eacdb4e314d05aabd77935d84febaba4cc1a5cee08d7a1cda5d",
  "derivedSha": "706886b58487c7e1fcf0256c2656507b0f662f96410acb751227da4d2965cc85",
  "anchorChain": true,
  "anchorBars": 5
});
export const DEC03_PROOFS=Object.freeze([
  {
    "id": "8ff099f83d30eeca9b0c349a81fcfdc48a0ca9d20b66514923cb3feec23287d8",
    "symbol": "XRPUSDT",
    "timeframe": "15m",
    "startMs": 1795046400000,
    "endMs": 1795478400000,
    "bars": 480,
    "launchMs": 1719403200000,
    "priority": 901,
    "older": false,
    "rawSha": "99caf443d306ab39c00ff7bed815825a87cda911639919671b8c12780d5e8f78",
    "derivedSha": "b5b4ad0d38290a27a3b9a9010a3e858bb8cd17a44620e991eaba87565d6d9e3f"
  },
  {
    "id": "cb497ef9f0e5e45f5a04a6e1c21975797b41f758cf181c8a926a51dc841ed6cc",
    "symbol": "AVAXUSDT",
    "timeframe": "30m",
    "startMs": 1726320600000,
    "endMs": 1727184600000,
    "bars": 480,
    "launchMs": 1719403200000,
    "priority": 127,
    "older": true,
    "rawSha": "8973e927f9e4a5b2f8feb8a8b640e6b1d0dd09c7a88547bfae0346a43a9fe54a",
    "derivedSha": "7e504f54dcab6e5d1f44c9ded86eb27cd9249cfd78b930848b27a105831a239a"
  }
]);
export function dec03Proof(j,older){return [...DEC03_PROOFS,XRP_15M_OLDER_PROOF,ADA_15M_OLDER_PROOF,AVAX_15M_OLDER_PROOF,AVAX_15M_REGULAR_PROOF].find(p=>p.older===older&&['id','symbol','timeframe','startMs','endMs','bars'].every(k=>p[k]===j?.[k]))??null;}
export const OLDER_VERSION='CJ_LEVEL6_EXPANSION_OLDER_V1',OLDER_TARGET=131610;
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const need=(v,m)=>{if(!v)throw Error(m)};
const PRIORITY=['1d','4h','1h','30m','15m'];
export function expansionWindows(plan){
 need(plan?.admissionReady===true&&plan.closedLoop===true&&plan.projection?.withinGuard===true,'ADMISSION_NOT_READY');
 need(plan.candidates?.length===5&&CANDIDATES.every(s=>plan.candidates.filter(c=>c.symbol===s).length===1),'INVALID_COHORT');
 const jobs=[];
 for(const timeframe of PRIORITY)for(const symbol of CANDIDATES){
  const c=plan.candidates.find(x=>x.symbol===symbol),step=VERIFIED_INTERVALS[timeframe],t=c.targets.find(x=>x.timeframe===timeframe);
  need(c.status==='METADATA_VALID'&&Number.isSafeInteger(c.launchMs)&&t?.symbol===symbol&&t.status==='AWAITING_DOUBLE_READ'&&t.startMs===Math.max(RANGE.startMs,Math.ceil(c.launchMs/step)*step+3*step)&&t.endMs===RANGE.endMs&&t.expectedBars===(t.endMs-t.startMs)/step&&t.expectedBars>=160,'INVALID_TARGET');
  for(let p=t.startMs;p<t.endMs;){
   let bars=Math.min(480,(t.endMs-p)/step);const rem=(t.endMs-p)/step-bars;if(rem>0&&rem<4)bars-=4-rem;
   need(Number.isInteger(bars)&&bars>=4&&bars<=480,'INVALID_WINDOW');
   const endMs=p+bars*step,id=hash([VERSION,symbol,timeframe,p,endMs]);
   jobs.push({id,symbol,timeframe,startMs:p,endMs,bars,launchMs:c.launchMs,priority:jobs.length});p=endMs;
  }
 }
 need(jobs.reduce((n,j)=>n+j.bars,0)===plan.expectedNewBars,'PLAN_COUNT_MISMATCH');
 return jobs;
}
export function olderExpansionWindows(plan){
 need(plan?.admissionReady===true&&plan.closedLoop===true&&plan.projection?.withinGuard===true,'ADMISSION_NOT_READY');
 need(plan.candidates?.length===5&&CANDIDATES.every(s=>plan.candidates.filter(c=>c.symbol===s&&c.status==='METADATA_VALID'&&c.launchMs===EXPANSION_LISTING_MS).length===1),'OLDER_METADATA_CHANGED');
 const jobs=[];
 for(const timeframe of PRIORITY)for(const symbol of CANDIDATES){
  const step=VERIFIED_INTERVALS[timeframe],start=Math.max(OLDER_EXPANSION_RANGE.startMs,Math.ceil(EXPANSION_LISTING_MS/step)*step+3*step);
  for(let p=start;p<OLDER_EXPANSION_RANGE.endMs;){
   let bars=Math.min(480,(OLDER_EXPANSION_RANGE.endMs-p)/step);const rem=(OLDER_EXPANSION_RANGE.endMs-p)/step-bars;if(rem>0&&rem<4)bars-=4-rem;
   const endMs=p+bars*step;need(Number.isInteger(bars)&&bars>=4&&bars<=480&&olderExpansionAllowed(symbol,timeframe,p,endMs),'INVALID_OLDER_WINDOW');
   jobs.push({id:hash([OLDER_VERSION,symbol,timeframe,p,endMs]),symbol,timeframe,startMs:p,endMs,bars,launchMs:EXPANSION_LISTING_MS,priority:jobs.length});p=endMs;
  }
 }
 need(jobs.reduce((n,j)=>n+j.bars,0)===OLDER_TARGET,'OLDER_PLAN_COUNT_MISMATCH');return jobs;
}
export async function initializeExpansionQueue(db,plan,older=false,cohort3=false){
 need(!(older&&cohort3),'COHORT3_PROTOCOL_CONFLICT');
 if(cohort3)need(plan?.admissionReady===true&&plan.projection?.withinGuard===true&&plan.expectedNewBars===COHORT3_TARGET,'COHORT3_ADMISSION');
 const protocol=cohort3?COHORT3_VERSION:older?OLDER_VERSION:VERSION,jobs=cohort3?cohort3Windows():older?olderExpansionWindows(plan):expansionWindows(plan);
 await initializeHistoricalLibrary(db);
 await db.query("CREATE TABLE IF NOT EXISTS cj_l6_expansion_windows (id char(64) PRIMARY KEY,protocol text NOT NULL,symbol text NOT NULL,timeframe text NOT NULL,start_ms bigint NOT NULL,end_ms bigint NOT NULL,bars integer NOT NULL,priority integer NOT NULL,status text NOT NULL DEFAULT 'PENDING',attempts integer NOT NULL DEFAULT 0,lease_token text,lease_until timestamptz,source_sha256 char(64),inserted_bars integer NOT NULL DEFAULT 0,error text,updated_at timestamptz NOT NULL DEFAULT now())");
 await db.query("INSERT INTO cj_l6_expansion_windows(id,protocol,symbol,timeframe,start_ms,end_ms,bars,priority) SELECT id,$2,symbol,timeframe,\"startMs\",\"endMs\",bars,priority FROM jsonb_to_recordset($1::jsonb) AS j(id text,symbol text,timeframe text,\"startMs\" bigint,\"endMs\" bigint,bars int,priority int) ON CONFLICT(id) DO NOTHING",[JSON.stringify(jobs),protocol]);
 const q=await db.query("SELECT trim(id) AS id,symbol,timeframe,start_ms,end_ms,bars FROM cj_l6_expansion_windows WHERE protocol=$1",[protocol]);
 const byId=new Map(jobs.map(j=>[j.id,j]));
 need(q.rows.length===jobs.length&&q.rows.every(r=>{const j=byId.get(r.id);return j&&r.symbol===j.symbol&&r.timeframe===j.timeframe&&Number(r.start_ms)===j.startMs&&Number(r.end_ms)===j.endMs&&Number(r.bars)===j.bars;}),'PERSISTED_PLAN_MISMATCH');
 return byId;
}
export async function runExpansionBatch(db,{limit=3,elapsedBudgetMs=45000,cohort3=false,preflight=cohort3?runCohort3Preflight:runExpansionPreflight,fetchWindow=fetchBitunixDataPilot,older=false,canonicalCount=true,preferDogeRepair=process.env.CJ_DOGE_TARGETED_REPAIR_ENABLED==='1',preferDec03Repair=true,fetchPage=makeBitunixFetchPage({fetchImpl:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(12000),cache:'no-store',credentials:'omit'})})}={}){
 need(!(older&&cohort3),'COHORT3_PROTOCOL_CONFLICT');
 if(cohort3){preferDogeRepair=false;preferDec03Repair=false;}
 need(Number.isInteger(limit)&&limit>=1&&limit<=6,'INVALID_BATCH');
 if(process.memoryUsage().rss>350*1024*1024)return {status:'PAUSED_MEMORY',noTrading:true};
 const plan=await preflight(db);if(!plan.admissionReady)return {status:'ADMISSION_PAUSED',reason:plan.status,projection:plan.projection,noTrading:true};
 const protocol=cohort3?COHORT3_VERSION:older?OLDER_VERSION:VERSION;
 if(older&&(!Number.isFinite(plan.projection.projectedBytes)||!Number.isFinite(plan.projection.thresholdBytes)||plan.projection.projectedBytes+OLDER_TARGET*1024>=plan.projection.thresholdBytes))return {status:'OLDER_CAPACITY_REVIEW',noTrading:true};
 const jobs=await initializeExpansionQueue(db,plan,older,cohort3),launched=Date.now(),results=[];
 const approvedId=preferDec03Repair?DEC03_PROOFS.find(p=>p.older===older)?.id??null:null;
 const eveningId=preferDec03Repair&&older?XRP_15M_OLDER_PROOF.id:null;
 const adaId=preferDec03Repair&&older?ADA_15M_OLDER_PROOF.id:null;
 const avaxId=preferDec03Repair?(older?AVAX_15M_OLDER_PROOF.id:AVAX_15M_REGULAR_PROOF.id):null;
 await db.query("UPDATE cj_l6_expansion_windows SET status='BLOCKED',error='FINAL_LEASE_EXPIRED',lease_token=NULL,lease_until=NULL WHERE protocol=$1 AND status='RUNNING' AND attempts>=5 AND lease_until<=now()",[protocol]);
 for(let i=0;i<limit&&(i===0||Date.now()-launched<elapsedBudgetMs);i++){
  const size=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');
  if(storageState(Number(size.rows[0]?.bytes)).warning||process.memoryUsage().rss>350*1024*1024)break;
  const token=randomUUID();
  const q=await db.query("WITH next AS (SELECT id FROM cj_l6_expansion_windows WHERE protocol=$1 AND attempts<5 AND (status='PENDING' OR (status IN ('RUNNING','RETRY') AND lease_until<=now()) OR (id=$5 AND status='RETRY' AND attempts=1 AND lease_token IS NULL AND error='EXPANSION_SOURCE_ONE_OR_BOTH_SNAPSHOTS_NOT_VERIFIED') OR (id=$6 AND status='RETRY' AND attempts=1 AND lease_token IS NULL AND error='EXPANSION_SOURCE_OHLC_PROVENANCE_OR_CONTINUITY_FAILED') OR (id=$7 AND status='RETRY' AND attempts=1 AND lease_token IS NULL AND error='EXPANSION_SOURCE_ONE_OR_BOTH_SNAPSHOTS_NOT_VERIFIED') OR (id=$8 AND status='RETRY' AND attempts=1 AND lease_token IS NULL AND error='EXPANSION_SOURCE_OHLC_PROVENANCE_OR_CONTINUITY_FAILED')) ORDER BY CASE WHEN $3::boolean AND id=$4 AND status IN ('RETRY','RUNNING') THEN 0 WHEN id=$5 AND status='RETRY' AND error='EXPANSION_SOURCE_ONE_OR_BOTH_SNAPSHOTS_NOT_VERIFIED' THEN 0 WHEN id=$6 AND status='RETRY' AND error='EXPANSION_SOURCE_OHLC_PROVENANCE_OR_CONTINUITY_FAILED' THEN 0 WHEN id=$7 AND status='RETRY' AND error='EXPANSION_SOURCE_ONE_OR_BOTH_SNAPSHOTS_NOT_VERIFIED' THEN 0 WHEN id=$8 AND status='RETRY' AND error='EXPANSION_SOURCE_OHLC_PROVENANCE_OR_CONTINUITY_FAILED' THEN 0 ELSE 1 END,attempts,priority FOR UPDATE SKIP LOCKED LIMIT 1) UPDATE cj_l6_expansion_windows j SET status='RUNNING',attempts=attempts+1,lease_token=$2,lease_until=now()+interval '15 minutes',updated_at=now() FROM next WHERE j.id=next.id RETURNING trim(j.id) AS id,j.symbol,j.timeframe,j.start_ms,j.end_ms,j.bars",[protocol,token,preferDogeRepair&&!older,DOGE_REPAIR_ID,approvedId,eveningId,adaId,avaxId]);
  if(!q.rowCount)break;
  const x=q.rows[0],j=jobs.get(x.id);
  need(j&&j.symbol===x.symbol&&j.timeframe===x.timeframe&&j.startMs===Number(x.start_ms)&&j.endMs===Number(x.end_ms)&&j.bars===Number(x.bars),'LEASE_PLAN_MISMATCH');
  const key=(cohort3?'cohort3-bitunix|':'level6-bitunix|')+j.symbol+'|'+j.timeframe+'|'+j.startMs;
  const dogeRepair=preferDogeRepair&&!older&&isApprovedDogeRepair(j);
  const targeted=preferDec03Repair?dec03Proof(j,older):null;
  try{
   let sha=await readStoredWindow(db,j,key),inserted=0;
   if(!sha){
    const guardedFetch=async opts=>{
     const step=VERIFIED_INTERVALS[j.timeframe];
     need(opts.symbol===j.symbol&&opts.timeframe===j.timeframe&&opts.closedBars===j.bars&&opts.historicalEndExclusiveMs===j.endMs&&j.startMs-opts.anchorBars*step>=Math.ceil(j.launchMs/step)*step,'FETCH_SCOPE');
     return fetchWindow({...opts,expansionOnly:true,olderExpansionOnly:older,cohort3Only:cohort3});
    };
    const z=await fetchHourlyVerifiedWindow({symbol:j.symbol,timeframe:j.timeframe,closedBars:j.bars,nowMs:Date.now(),historicalEndExclusiveMs:j.endMs,fetchPage,retries:1},{fetchWindow:guardedFetch,allowAnchorChain:dogeRepair||targeted?.anchorChain===true});
    need(z.readback.status==='STABLE_TWO_READS','EXPANSION_SOURCE_'+(z.first?.reason??z.readback.reason));
    if(dogeRepair)need(z.first.provenance.rawSha256===DOGE_REPAIR_SHA,'DOGE_REPAIR_SOURCE_CHANGED');
    if(targeted)need((targeted.anchorBars==null||z.anchorBars===targeted.anchorBars)&&z.first.provenance.rawSha256===targeted.rawSha&&z.first.provenance.derivedSha256===targeted.derivedSha,'DEC03_APPROVED_SOURCE_CHANGED');
    const v=validateHistoricalSource(z.first,z.readback,{expansionOnly:true,olderExpansionOnly:older,cohort3Only:cohort3});
    need(v.symbol===j.symbol&&v.timeframe===j.timeframe&&v.startMs===j.startMs&&v.endMs===j.endMs&&v.rows.length===j.bars,'WINDOW_PROOF_MISMATCH');
    const saved=await ingestVerifiedHistoricalSource(db,{first:z.first,repeat:z.readback,sourceKey:key,archiveEvidence:true,expansionOnly:true,olderExpansionOnly:older,cohort3Only:cohort3});
    inserted=saved.insertedBars;sha=await readStoredWindow(db,j,key);need(sha,'EXPANSION_RECEIPT_MISSING');
   }
   if(dogeRepair)need(sha===DOGE_REPAIR_SHA,'DOGE_REPAIR_RECEIPT_CHANGED');
   if(targeted)need(sha===targeted.rawSha,'DEC03_APPROVED_RECEIPT_CHANGED');
   const save=await db.query("UPDATE cj_l6_expansion_windows SET status='VERIFIED',source_sha256=$3,inserted_bars=$4,lease_token=NULL,lease_until=NULL,error=NULL,updated_at=now() WHERE id=$1 AND lease_token=$2 RETURNING id",[j.id,token,sha,inserted]);
   need(save.rowCount===1,'LEASE_LOST');
   results.push({symbol:j.symbol,timeframe:j.timeframe,bars:j.bars,inserted,status:'VERIFIED',sourceSha256:sha,...(targeted?{repair:targeted.id===AVAX_15M_REGULAR_PROOF.id?'DEC05_AVAX_15M_REGULAR_EXACT_ANCHOR_CHAIN':targeted.id===AVAX_15M_OLDER_PROOF.id?'DEC04_AVAX_15M_EXACT_ANCHOR_CHAIN':targeted.id===ADA_15M_OLDER_PROOF.id?'DEC04_ADA_EXACT_VERIFIED_RETRY':targeted.anchorChain?'XRP_15M_OLDER_EXACT_ANCHOR_CHAIN':'DEC03_EXACT_VERIFIED_RETRY',windowId:j.id,startMs:j.startMs,endMs:j.endMs}:{}),...(dogeRepair?{repair:'APPROVED_DOGE_ANCHOR_CHAIN',windowId:j.id,startMs:j.startMs,endMs:j.endMs}: {})});
  }catch(e){
   const reason=String(e?.message??e).slice(0,180);
   await db.query("UPDATE cj_l6_expansion_windows SET status=CASE WHEN attempts>=5 THEN 'BLOCKED' ELSE 'RETRY' END,error=$3,lease_token=NULL,lease_until=now()+interval '1 hour'*power(2,LEAST(attempts-1,4)),updated_at=now() WHERE id=$1 AND lease_token=$2",[j.id,token,reason]);
   results.push({symbol:j.symbol,timeframe:j.timeframe,bars:j.bars,status:'BLOCKED',reason,windowId:j.id,startMs:j.startMs,endMs:j.endMs});
   if(/CAPACITY_GUARD|STORAGE_BUDGET|STORAGE_USAGE_UNKNOWN/.test(reason))break;
  }
 }
 const q=await db.query("SELECT status,count(*)::int AS windows,coalesce(sum(bars),0)::int AS bars FROM cj_l6_expansion_windows WHERE protocol=$1 GROUP BY status",[protocol]);
 const verified=q.rows.find(x=>x.status==='VERIFIED');
 const total=canonicalCount?await db.query('SELECT count(*)::bigint AS bars FROM cj_historical_candles'):null;
 return {status:'EXPANSION_BATCH_COMPLETE',attempted:results.length,inserted:results.reduce((n,x)=>n+(x.inserted??0),0),verifiedBars:Number(verified?.bars??0),targetBars:older?OLDER_TARGET:plan.expectedNewBars,protocol,bitunixCanonicalRows:total?Number(total.rows[0]?.bars):null,canonicalCountStatus:total?'EXACT':'DEFERRED_TO_HOURLY_AUDIT',counts:q.rows,samples:results,noTrading:true,noPromotion:true};
}
