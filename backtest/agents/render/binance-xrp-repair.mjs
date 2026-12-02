import {EXPANSION_PROTOCOL} from './binance-library.mjs';
import {runBinanceGapMerge} from './binance-gap-merge.mjs';
import {runBinanceCompositeIntegration} from './binance-composite-integration.mjs';
import {XRP_KEYS} from './binance-xrp-repair-scope.mjs';
export async function runXrpRepair(db,{env=process.env,fetchImpl=fetch}={}){
 if(env.CJ_XRP_COMPOSITE_REPAIR_ENABLED!=='1')return {status:'XRP_REPAIR_DISABLED'};
 const q=await db.query("SELECT archive_key,status FROM cj_binance_um_archive_queue WHERE protocol=$1 AND archive_key=ANY($2::text[]) ORDER BY archive_key",[EXPANSION_PROTOCOL,XRP_KEYS]);
 if(q.rowCount!==XRP_KEYS.length)return {status:'XRP_REPAIR_AWAITING_QUEUE'};
 if(q.rows.every(r=>r.status==='VERIFIED'))return {status:'XRP_REPAIR_COMPLETE',verifiedArchives:XRP_KEYS.length};
 const opts={env,protocol:EXPANSION_PROTOCOL,fetchImpl};
 // Same staged-source and canonical replay implementation as SOL. At most one staged and one integrated per pass.
 const staged=await runBinanceGapMerge(db,opts);
 const canonical=await runBinanceCompositeIntegration(db,opts);
 return {status:'XRP_REPAIR_PASS',staged,canonical};
}
