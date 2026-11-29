/* Permanent, source-scoped anomaly registry. Explicit hold is not proof of recovery. */
import {createHash} from 'node:crypto';
export const VERSION='CJ_HISTORICAL_ANOMALY_V1';
const sha=x=>createHash('sha256').update(x).digest('hex'),need=(v,m)=>{if(!v)throw Error(m)};
const TF={ '1m':60000,'5m':300000,'15m':900000,'30m':1800000,'1h':3600000,'4h':14400000,'1d':86400000 };
export function anomalyKey({exchange,symbol,timeframe,time}){
 need(['BITUNIX','BINANCE_UM'].includes(exchange)&&/^[A-Z0-9]{3,40}$/.test(symbol)&&TF[timeframe]&&Number.isSafeInteger(time)&&time>0&&time%TF[timeframe]===0,'ANOMALY_SCOPE');
 return sha(JSON.stringify([VERSION,exchange,symbol,timeframe,time]));
}
export async function initializeAnomalyRegistry(db){
 await db.query("CREATE TABLE IF NOT EXISTS cj_historical_anomalies (id char(64) PRIMARY KEY,exchange text NOT NULL,symbol text NOT NULL,timeframe text NOT NULL,open_ms bigint NOT NULL,status text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(exchange,symbol,timeframe,open_ms))");
 await db.query("CREATE TABLE IF NOT EXISTS cj_historical_anomaly_evidence (id char(64) PRIMARY KEY,anomaly_id char(64) NOT NULL REFERENCES cj_historical_anomalies(id),body text NOT NULL,body_sha256 char(64) NOT NULL,created_at timestamptz NOT NULL DEFAULT now())");
}
export async function recordAnomaly(db,scope,evidence){
 const id=anomalyKey(scope),body=JSON.stringify({version:VERSION,scope,evidence,policy:{automaticRetry:false,backtestAcrossGap:false,noSyntheticBars:true}}),digest=sha(body),event=sha(JSON.stringify([id,digest]));
 need(Buffer.byteLength(body)<=200000,'ANOMALY_EVIDENCE_SIZE');
 await db.query("INSERT INTO cj_historical_anomalies(id,exchange,symbol,timeframe,open_ms,status) VALUES($1,$2,$3,$4,$5,'HOLD_MANUAL_REVIEW') ON CONFLICT(id) DO NOTHING",[id,scope.exchange,scope.symbol,scope.timeframe,scope.time]);
 await db.query("INSERT INTO cj_historical_anomaly_evidence(id,anomaly_id,body,body_sha256) VALUES($1,$2,$3,$4) ON CONFLICT(id) DO NOTHING",[event,id,body,digest]);
 const r=await db.query("SELECT body,trim(body_sha256) AS sha FROM cj_historical_anomaly_evidence WHERE id=$1 AND anomaly_id=$2",[event,id]);
 need(r.rowCount===1&&r.rows[0].sha===digest&&sha(r.rows[0].body)===digest,'ANOMALY_READBACK');
 return {id,event,evidenceSha256:digest};
}
export async function heldAnomalies(db,{exchange,symbol,timeframe,startMs,endMs}){
 const q=await db.query("SELECT open_ms,trim(id) AS id,status FROM cj_historical_anomalies WHERE exchange=$1 AND symbol=$2 AND timeframe=$3 AND open_ms>=$4 AND open_ms<$5 AND status='HOLD_MANUAL_REVIEW' ORDER BY open_ms",[exchange,symbol,timeframe,startMs,endMs]);
 return q.rows.map(r=>({time:Number(r.open_ms),id:r.id,status:r.status}));
}
export function splitContiguous(rows,step){
 const out=[];let current=[];
 for(const r of rows){if(current.length&&r.time!==current.at(-1).time+step){out.push(current);current=[];}current.push(r);}
 if(current.length)out.push(current);return out;
}

/* Explicit guard for the approved older PEPE scope; all other existing readers
 * retain their strict chronology/count guards. Broader adoption is separate. */
export async function assertOlderPepeNoHolds(db,{symbol,timeframe,startMs,endMs}){
 if(symbol!=='1000PEPEUSDT'||!['15m','30m'].includes(timeframe)||startMs>=Date.UTC(2024,10,24))return;
 const holds=await heldAnomalies(db,{exchange:'BITUNIX',symbol,timeframe,startMs,endMs});
 if(holds.length)throw Error('HISTORICAL_REPLAY_REGISTERED_ANOMALY_HOLD');
}
