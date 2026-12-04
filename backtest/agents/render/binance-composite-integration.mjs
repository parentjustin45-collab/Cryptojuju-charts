/* Canonical Binance composite receipts: original monthly ZIP remains intact,
 * daily originals remain in the immutable staged evidence, manifest is explicit.
 * Never disguise a composite as a native monthly archive. */
import {createHash} from 'node:crypto';
import {planArchives,parseArchive,PROTOCOL,TARGET,EXPANSION_PROTOCOL,EXPANSION_TARGET,COHORT3_PROTOCOL,COHORT3_TARGET,COHORT3_ARCHIVES} from './binance-library.mjs';
import {VERSION as MERGE_VERSION,parseCompositeSource,dailyJob,mergeRows} from './binance-gap-merge.mjs';
import {storageState} from './storage-policy.mjs';
import {repairScope,repairProtocol,XRP_KEYS,XRP_MERGE_VERSION,XRP_INTEGRATION_VERSION,DEC04_KEYS,DEC04_MERGE_VERSION,DEC04_INTEGRATION_VERSION,requireRepairProof} from './binance-xrp-repair-scope.mjs';
export const VERSION='CJ_BINANCE_SOL_COMPOSITE_INTEGRATION_V1';
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(v,m)=>{if(!v)throw Error(m)};
const digestRE=/^[a-f0-9]{64}$/;
export function replayComposite(j,raw,digest,sources){
 const protocol=repairProtocol(j),mergeVersion=protocol===EXPANSION_PROTOCOL?XRP_MERGE_VERSION:protocol===COHORT3_PROTOCOL?DEC04_MERGE_VERSION:MERGE_VERSION;
 need(repairScope(j,protocol),'COMPOSITE_INTEGRATION_SCOPE');
 need(digestRE.test(digest)&&sha(raw)===digest,'COMPOSITE_REPORT_SHA');
 const r=JSON.parse(raw),id=sha(JSON.stringify([mergeVersion,j.key]));
 need(r.version===mergeVersion&&r.id===id&&r.key===j.key&&r.symbol===j.symbol&&r.timeframe===j.timeframe&&r.bars===j.bars&&r.status==='COMPOSITE_VERIFIED_STAGED'&&r.noSyntheticBars===true&&r.noCanonicalWrites===true&&r.noRetryReset===true&&r.noTrading===true,'COMPOSITE_REPORT_SCOPE');
 need(Array.isArray(r.sources)&&r.sources.length>=2&&r.sources.length<=4&&sources.length===r.sources.length&&new Set(sources.map(s=>s.source_key)).size===sources.length&&r.sources[0].key===j.key,'COMPOSITE_SOURCE_COUNT');
 const parse=(job,index)=>{
  const expected=r.sources[index],s=sources.find(x=>x.source_key===job.key);
  need(s&&expected.key===job.key&&digestRE.test(expected.sha256)&&s.sha===expected.sha256&&Buffer.isBuffer(s.zip_bytes)&&s.zip_bytes.length===expected.bytes&&sha(s.zip_bytes)===s.sha,'COMPOSITE_SOURCE_READBACK');
  return {job,...parseCompositeSource(job,{zip:s.zip_bytes,digest:s.sha})};
 };
 const monthly=parse(j,0),dates=monthly.check.missingDays;
 need(dates.length===r.sources.length-1&&dates.length<=3,'COMPOSITE_MISSING_DAYS');
 const daily=dates.map((d,i)=>{const v=parse(dailyJob(j,d),i+1);need(v.check.missing.length===0,'COMPOSITE_DAILY_GAP');return v;});
 const merged=mergeRows(j,monthly.rows,daily);
 requireRepairProof(j,r.sources,merged);
 const provenanceSha256=sha(JSON.stringify(merged.rows.map(x=>[x.open_ms,x.sourceKey])));
 need(merged.sequenceSha256===r.sequenceSha256&&provenanceSha256===r.provenanceSha256&&merged.recoveredBars===r.recoveredBars&&merged.recoveredBars===monthly.check.missing.length&&merged.rows.length===j.bars,'COMPOSITE_REPLAY_MISMATCH');
 return {...merged,id,reportSha256:digest,provenanceSha256,monthlySha:r.sources[0].sha256,monthlyZip:sources.find(s=>s.source_key===j.key).zip_bytes,sourceCount:sources.length};
}
export async function initCompositeIntegration(db){
 await db.query("ALTER TABLE cj_binance_um_receipts ADD COLUMN IF NOT EXISTS receipt_kind text NOT NULL DEFAULT 'NATIVE_ZIP'");
 await db.query("CREATE TABLE IF NOT EXISTS cj_binance_composite_integrations (archive_key text PRIMARY KEY REFERENCES cj_binance_um_receipts(archive_key),composite_id char(64) UNIQUE NOT NULL REFERENCES cj_binance_gap_composites(id),staged_sha256 char(64) NOT NULL,report text NOT NULL,report_sha256 char(64) NOT NULL,created_at timestamptz NOT NULL DEFAULT now())");
}
async function readStaged(db,j){
 const q=await db.query("SELECT trim(id) AS id,report,trim(report_sha256) AS sha FROM cj_binance_gap_composites WHERE archive_key=$1 AND status='VERIFIED_STAGED'",[j.key]);
 need(q.rowCount===1,'COMPOSITE_STAGED_MISSING');
 const s=await db.query("SELECT source_key,trim(zip_sha256) AS sha,zip_bytes FROM cj_binance_gap_composite_sources WHERE id=$1",[q.rows[0].id]);
 const p=replayComposite(j,q.rows[0].report,q.rows[0].sha,s.rows);need(p.id===q.rows[0].id,'COMPOSITE_ID');return p;
}
export async function replayCanonicalBinanceReceipt(db,j,receipt){
 // Native receipts retain the original parser and original semantics.
 const kind=receipt.receipt_kind??'NATIVE_ZIP';
 if(kind==='NATIVE_ZIP'){
  const p=parseArchive(j,receipt.zip_bytes,receipt.digest);
  need(p.sequenceSha256===receipt.seq&&Number(receipt.bars)===j.bars,'BINANCE_RECEIPT_SEQUENCE');return p;
 }
 need(kind==='OFFICIAL_COMPOSITE_V1','BINANCE_RECEIPT_KIND');
 const i=await db.query("SELECT trim(composite_id) AS id,trim(staged_sha256) AS staged_sha,report,trim(report_sha256) AS sha FROM cj_binance_composite_integrations WHERE archive_key=$1",[j.key]);
 need(i.rowCount===1&&sha(i.rows[0].report)===i.rows[0].sha,'COMPOSITE_CANONICAL_MANIFEST_SHA');
 const r=JSON.parse(i.rows[0].report),p=await readStaged(db,j);
 need(r.version===(repairProtocol(j)===EXPANSION_PROTOCOL?XRP_INTEGRATION_VERSION:repairProtocol(j)===COHORT3_PROTOCOL?DEC04_INTEGRATION_VERSION:VERSION)&&r.archiveKey===j.key&&r.compositeId===p.id&&i.rows[0].id===p.id&&r.stagedSha256===p.reportSha256&&i.rows[0].staged_sha===p.reportSha256&&r.bars===j.bars&&r.sequenceSha256===p.sequenceSha256&&r.provenanceSha256===p.provenanceSha256&&r.monthlySha256===p.monthlySha&&r.recoveredBars===p.recoveredBars&&r.sourceCount===p.sourceCount&&r.noSyntheticBars===true&&r.noTrading===true,'COMPOSITE_CANONICAL_MANIFEST_SCOPE');
 need(receipt.digest===p.monthlySha&&Buffer.isBuffer(receipt.zip_bytes)&&sha(receipt.zip_bytes)===p.monthlySha&&receipt.zip_bytes.equals(p.monthlyZip)&&receipt.seq===p.sequenceSha256&&Number(receipt.bars)===j.bars,'COMPOSITE_CANONICAL_RECEIPT');
 return p;
}
export async function runBinanceCompositeIntegration(db,{env=process.env,protocol=PROTOCOL}={}){
 need([PROTOCOL,EXPANSION_PROTOCOL,COHORT3_PROTOCOL].includes(protocol),'COMPOSITE_PROTOCOL');
 if(env.CJ_BINANCE_COMPOSITE_INTEGRATION_ENABLED!=='1')return {status:'COMPOSITE_INTEGRATION_DISABLED'};
 if(process.memoryUsage().rss>280*1048576)return {status:'PAUSED_MEMORY'};
 const cap=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');if(storageState(Number(cap.rows[0]?.bytes)).warning)return {status:'PAUSED_STORAGE'};
 await initCompositeIntegration(db);
 const q=await db.query("SELECT q.archive_key,q.symbol,q.timeframe,q.start_ms,q.end_ms,q.bars FROM cj_binance_um_archive_queue q JOIN cj_binance_gap_composites s USING(archive_key) LEFT JOIN cj_binance_composite_integrations i USING(archive_key) WHERE q.protocol=$1 AND ($1=$2 OR q.archive_key=ANY($3::text[])) AND q.status IN ('RETRY','BLOCKED') AND q.error='ARCHIVE_TARGET_GAP' AND s.status='VERIFIED_STAGED' AND i.archive_key IS NULL ORDER BY q.priority",[protocol,PROTOCOL,protocol===COHORT3_PROTOCOL?DEC04_KEYS:XRP_KEYS]);
 const jobs=new Map(planArchives(protocol).map(j=>[j.key,j]));
 for(const x of q.rows){
  const j=jobs.get(x.archive_key);need(j&&j.symbol===x.symbol&&j.timeframe===x.timeframe&&j.startMs===Number(x.start_ms)&&j.endMs===Number(x.end_ms)&&j.bars===Number(x.bars),'COMPOSITE_INTEGRATION_QUEUE_SCOPE');
  const c=await db.connect();
  try{
   await c.query('BEGIN');
   await c.query("SELECT pg_advisory_xact_lock(hashtext('CJ_BINANCE_UM_LIBRARY_V1'))");
   const lock=await c.query("SELECT status,error,protocol,symbol,timeframe,start_ms,end_ms,bars FROM cj_binance_um_archive_queue WHERE archive_key=$1 FOR UPDATE",[j.key]);
   const l=lock.rows[0];need(l&&['RETRY','BLOCKED'].includes(l.status)&&l.error==='ARCHIVE_TARGET_GAP'&&l.protocol===protocol&&l.symbol===j.symbol&&l.timeframe===j.timeframe&&Number(l.start_ms)===j.startMs&&Number(l.end_ms)===j.endMs&&Number(l.bars)===j.bars,'COMPOSITE_INTEGRATION_LEASE');
   const p=await readStaged(c,j);
   const size=await c.query('SELECT pg_database_size(current_database())::bigint AS bytes');need(!storageState(Number(size.rows[0]?.bytes),undefined,p.monthlyZip.length+p.rows.length*1024+1000000).warning,'COMPOSITE_INTEGRATION_CAPACITY');
   await c.query("INSERT INTO cj_binance_um_receipts(archive_key,zip_sha256,sequence_sha256,zip_bytes,bars,receipt_kind) VALUES($1,$2,$3,$4,$5,'OFFICIAL_COMPOSITE_V1')",[j.key,p.monthlySha,p.sequenceSha256,p.monthlyZip,j.bars]);
   const ins=await c.query("INSERT INTO cj_binance_um_candles(symbol,timeframe,open_ms,open_price,high_price,low_price,close_price,volume,candle_sha256,archive_key) SELECT $2,$3,v.open_ms,v.open,v.high,v.low,v.close,v.volume,v.candle_sha256,$4 FROM jsonb_to_recordset($1::jsonb) AS v(open_ms bigint,open double precision,high double precision,low double precision,close double precision,volume double precision,candle_sha256 text)",[JSON.stringify(p.rows),j.symbol,j.timeframe,j.key]);need(ins.rowCount===j.bars,'COMPOSITE_INSERT_COUNT');
   const got=await c.query("SELECT open_ms,open_price,high_price,low_price,close_price,volume,trim(candle_sha256) AS sha,archive_key FROM cj_binance_um_candles WHERE symbol=$1 AND timeframe=$2 AND open_ms>=$3 AND open_ms<$4 ORDER BY open_ms",[j.symbol,j.timeframe,j.startMs,j.endMs]);
   need(got.rowCount===j.bars&&got.rows.every((v,i)=>v.archive_key===j.key&&Number(v.open_ms)===p.rows[i].open_ms&&v.sha===p.rows[i].candle_sha256&&sha(JSON.stringify(['BINANCE_UM',j.symbol,j.timeframe,Number(v.open_ms),...['open_price','high_price','low_price','close_price','volume'].map(k=>Number(v[k]))]))===v.sha),'COMPOSITE_DB_READBACK');
   const report={version:protocol===PROTOCOL?VERSION:protocol===EXPANSION_PROTOCOL?XRP_INTEGRATION_VERSION:DEC04_INTEGRATION_VERSION,archiveKey:j.key,compositeId:p.id,stagedSha256:p.reportSha256,symbol:j.symbol,timeframe:j.timeframe,bars:j.bars,recoveredBars:p.recoveredBars,sourceCount:p.sourceCount,monthlySha256:p.monthlySha,sequenceSha256:p.sequenceSha256,provenanceSha256:p.provenanceSha256,noSyntheticBars:true,noTrading:true};
   const body=JSON.stringify(report),digest=sha(body);
   await c.query("INSERT INTO cj_binance_composite_integrations(archive_key,composite_id,staged_sha256,report,report_sha256) VALUES($1,$2,$3,$4,$5)",[j.key,p.id,p.reportSha256,body,digest]);
   const r=await c.query("SELECT trim(zip_sha256) AS digest,trim(sequence_sha256) AS seq,zip_bytes,bars,receipt_kind FROM cj_binance_um_receipts WHERE archive_key=$1",[j.key]);need(r.rowCount===1&&r.rows[0].receipt_kind==='OFFICIAL_COMPOSITE_V1','COMPOSITE_RECEIPT_READBACK');
   const replay=await replayCanonicalBinanceReceipt(c,j,r.rows[0]);need(replay.sequenceSha256===p.sequenceSha256&&JSON.stringify(replay.rows)===JSON.stringify(p.rows),'COMPOSITE_READER_REPLAY');
   const done=await c.query("UPDATE cj_binance_um_archive_queue SET status='VERIFIED',lease_token=NULL,lease_until=NULL,error=NULL,updated_at=now() WHERE archive_key=$1 AND status IN ('RETRY','BLOCKED') RETURNING archive_key",[j.key]);need(done.rowCount===1,'COMPOSITE_QUEUE_UPDATE');
   await c.query('COMMIT');
   return {status:'BINANCE_COMPOSITE_CANONICAL_VERIFIED',reportSha256:digest,insertedBars:ins.rowCount,readerReplayVerified:true,...report};
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 }
 const stats=await db.query("SELECT count(*)::int AS archives,coalesce(sum(bars),0)::int AS bars FROM cj_binance_um_archive_queue WHERE protocol=$1 AND status='VERIFIED'",[protocol]);
 return {status:'COMPOSITE_INTEGRATION_NO_NEW_WORK',verifiedArchives:Number(stats.rows[0]?.archives),verifiedBars:Number(stats.rows[0]?.bars),targetBars:protocol===PROTOCOL?TARGET:protocol===EXPANSION_PROTOCOL?EXPANSION_TARGET:COHORT3_TARGET,targetArchives:protocol===PROTOCOL?1775:protocol===EXPANSION_PROTOCOL?2075:COHORT3_ARCHIVES,noTrading:true};
}
