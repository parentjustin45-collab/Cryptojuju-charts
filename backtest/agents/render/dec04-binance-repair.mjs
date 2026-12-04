import {COHORT3_PROTOCOL} from './binance-library.mjs';
import {runBinanceGapMerge} from './binance-gap-merge.mjs';
import {runBinanceCompositeIntegration} from './binance-composite-integration.mjs';
import {DEC04_KEYS} from './binance-xrp-repair-scope.mjs';
export async function runDec04Repair(db,{env=process.env,fetchImpl=fetch}={}){
 if(env.CJ_BINANCE_EXPANSION_ENABLED!=='1'||env.CJ_BINANCE_GAP_MERGE_ENABLED!=='1'||env.CJ_BINANCE_COMPOSITE_INTEGRATION_ENABLED!=='1')return {status:'DEC04_REPAIR_DISABLED'};
 const q=await db.query("SELECT archive_key,status FROM cj_binance_um_archive_queue WHERE protocol=$1 AND archive_key=ANY($2::text[]) ORDER BY archive_key",[COHORT3_PROTOCOL,DEC04_KEYS]);
 if(q.rowCount!==DEC04_KEYS.length)return {status:'DEC04_REPAIR_AWAITING_QUEUE'};
 if(q.rows.every(r=>r.status==='VERIFIED'))return {status:'DEC04_REPAIR_COMPLETE',verifiedArchives:DEC04_KEYS.length};
 const opts={env,protocol:COHORT3_PROTOCOL,fetchImpl};
 const staged=await runBinanceGapMerge(db,opts),canonical=await runBinanceCompositeIntegration(db,opts);
 return {status:'DEC04_REPAIR_PASS',staged,canonical};
}
