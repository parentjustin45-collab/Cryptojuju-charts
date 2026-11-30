/* Immutable, deduplicated, readback-verified descriptive reports.
 * No scheduler integration; both replay and archive are disabled by default.
 * Never persist partial/failed reports or export retrospective labels to AI. */
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {runAuditedSegmentReplay,VERSION as REPLAY} from './historical-segmented-replay.mjs';
import {VERSION as PIVOTS} from './historical-segmented-pivots.mjs';
import {storageState,storageBudget} from './storage-policy.mjs';
export const VERSION='CJ_SEGMENTED_REPORT_ARCHIVE_V1',MAX_REPORT_BYTES=48*1024*1024;
const sha=x=>createHash('sha256').update(x).digest('hex'),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),need=(v,m)=>{if(!v)throw Error(m)};
export function encodeReport(report){
 const {reportSha256,...body}=report;
 need(report.protocol===REPLAY&&report.status==='SEGMENT_DESCRIPTIVE_BASELINE'&&report.pivotDiagnostics?.protocol===PIVOTS&&report.pivotDiagnostics.noTrainingExport===true&&report.noTrading===true&&report.noPromotion===true&&report.noCrossGapReplay===true&&hex(report.manifestSha256)&&hex(report.segment?.sequenceSha256)&&hex(reportSha256)&&sha(JSON.stringify(body))===reportSha256,'SEGMENT_ARCHIVE_REPORT_SCOPE');
 const identity=JSON.stringify([VERSION,report.protocol,report.pivotDiagnostics.protocol,report.manifestSha256,report.exchange,report.symbol,report.timeframe,report.segment.startMs,report.segment.endMs,report.segment.sequenceSha256,report.priceStep,report.priceStepSource]);
 return encodeVerifiedReport(report,identity);
}
// Shared codec; callers must validate their specific report contract first.
export function encodeVerifiedReport(report,identity,{maxBytes=MAX_REPORT_BYTES}={}){
 const {reportSha256,...body}=report;
 need(typeof identity==='string'&&identity.length>0&&identity.length<=8192&&hex(reportSha256)&&sha(JSON.stringify(body))===reportSha256,'SEGMENT_ARCHIVE_REPORT_SCOPE');
 const raw=Buffer.from(JSON.stringify(report));
 need(Number.isSafeInteger(maxBytes)&&maxBytes>0&&maxBytes<=MAX_REPORT_BYTES&&raw.length<=maxBytes,'SEGMENT_ARCHIVE_SIZE');
 return {id:sha(identity),identity,reportSha256,archiveSha256:sha(raw),rawBytes:raw.length,gzip:gzipSync(raw)};
}
export function verifyArchive(row,encoded){
 need(row&&row.identity===encoded.identity&&row.report_sha===encoded.reportSha256&&row.archive_sha===encoded.archiveSha256&&Number(row.raw_bytes)===encoded.rawBytes,'SEGMENT_ARCHIVE_CONFLICT');
 const raw=gunzipSync(row.report_gzip,{maxOutputLength:MAX_REPORT_BYTES});
 need(raw.length===encoded.rawBytes&&sha(raw)===encoded.archiveSha256,'SEGMENT_ARCHIVE_READBACK_SHA');
 const report=JSON.parse(raw.toString('utf8')),{reportSha256,...body}=report;
 need(reportSha256===encoded.reportSha256&&sha(JSON.stringify(body))===reportSha256,'SEGMENT_ARCHIVE_READBACK_REPORT');
 return report;
}
export async function initializeSegmentArchive(db){
 await db.query("CREATE TABLE IF NOT EXISTS cj_segmented_historical_reports(id char(64) PRIMARY KEY,identity text NOT NULL,report_sha256 char(64) NOT NULL,archive_sha256 char(64) NOT NULL,raw_bytes bigint NOT NULL,report_gzip bytea NOT NULL,created_at timestamptz NOT NULL DEFAULT now())");
}
export async function insertSegmentArchive(db,x){
 return db.query("INSERT INTO cj_segmented_historical_reports(id,identity,report_sha256,archive_sha256,raw_bytes,report_gzip) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO NOTHING RETURNING id",[x.id,x.identity,x.reportSha256,x.archiveSha256,x.rawBytes,x.gzip]);
}
export async function readSegmentArchive(db,id){
 return db.query("SELECT identity,trim(report_sha256) AS report_sha,trim(archive_sha256) AS archive_sha,raw_bytes,report_gzip FROM cj_segmented_historical_reports WHERE id=$1",[id]);
}
export async function archiveAuditedSegment(db,opts={}){
 const env=opts.env??process.env;
 if(env.CJ_HISTORICAL_SEGMENTED_ARCHIVE_ENABLED!=='1'||env.CJ_HISTORICAL_SEGMENTED_REPLAY_ENABLED!=='1'||env.CJ_HISTORICAL_SEGMENTED_INPUT_ENABLED!=='1')return {status:'SEGMENT_ARCHIVE_DISABLED',noTrading:true};
 if(process.memoryUsage().rss>=220*1048576)return {status:'SEGMENT_ARCHIVE_PAUSED_MEMORY',noTrading:true};
 const cap=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');
 if(storageState(Number(cap.rows[0]?.bytes),storageBudget(env)).warning)return {status:'SEGMENT_ARCHIVE_PAUSED_STORAGE',noTrading:true};
 const report=await runAuditedSegmentReplay(db,opts);
 if(report.status!=='SEGMENT_DESCRIPTIVE_BASELINE')return report;
 if(process.memoryUsage().rss>=240*1048576)return {status:'SEGMENT_ARCHIVE_PAUSED_MEMORY',noTrading:true};
 const x=encodeReport(report);
 const size=await db.query('SELECT pg_database_size(current_database())::bigint AS bytes');
 if(storageState(Number(size.rows[0]?.bytes),storageBudget(env),x.gzip.length*3+65536).warning)return {status:'SEGMENT_ARCHIVE_PAUSED_STORAGE',noTrading:true};
 await initializeSegmentArchive(db);
 const save=await insertSegmentArchive(db,x);
 const q=await readSegmentArchive(db,x.id);
 need(q.rowCount===1,'SEGMENT_ARCHIVE_MISSING');
 verifyArchive(q.rows[0],x);
 return {status:save.rowCount?'SEGMENT_REPORT_ARCHIVED_VERIFIED':'SEGMENT_REPORT_ALREADY_ARCHIVED_VERIFIED',id:x.id,reportSha256:x.reportSha256,archiveSha256:x.archiveSha256,bytes:x.rawBytes,exchange:report.exchange,symbol:report.symbol,timeframe:report.timeframe,bars:report.segment.bars,noTrading:true,noTrainingExport:true};
}
