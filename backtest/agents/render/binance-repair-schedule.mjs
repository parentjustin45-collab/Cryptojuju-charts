/* Reserved repair windows separate from :04/:14/:24/:34/:44/:54 specialists.
 * One merge and one integration per ten-minute UTC bucket. :x2 preferred,
 * :x3 fallback if the preceding tick was busy. Use tick START, not shifting
 * wall clock after work; a durable claim prevents repeated passes on restart.
 * No extra network work after all target archives are canonical. */
export const VERSION='CJ_BINANCE_REPAIR_SLOT_V1';
export function repairSlot(now){
 if(!(now instanceof Date)||!Number.isFinite(now.getTime()))throw Error('REPAIR_SLOT_DATE');
 const minute=now.getUTCMinutes();
 if(![2,3].includes(minute%10))return null;
 return new Date(Math.floor(now.getTime()/600000)*600000).toISOString();
}
export async function runReservedBinanceRepair(db,now,{env=process.env,merge,integrate}={}){
 const slot=repairSlot(now),doMerge=env.CJ_BINANCE_GAP_MERGE_ENABLED==='1',doIntegrate=env.CJ_BINANCE_COMPOSITE_INTEGRATION_ENABLED==='1';
 if(!slot||(!doMerge&&!doIntegrate))return null;
 if((doMerge&&typeof merge!=='function')||(doIntegrate&&typeof integrate!=='function'))throw Error('REPAIR_SLOT_RUNNERS');
 await db.query("CREATE TABLE IF NOT EXISTS cj_binance_repair_slots (slot timestamptz PRIMARY KEY,protocol text NOT NULL,status text NOT NULL,report jsonb,created_at timestamptz NOT NULL DEFAULT now())");
 const claim=await db.query("INSERT INTO cj_binance_repair_slots(slot,protocol,status) VALUES($1,$2,'RUNNING') ON CONFLICT(slot) DO NOTHING RETURNING slot",[slot,VERSION]);
 if(!claim.rowCount)return {status:'REPAIR_SLOT_ALREADY_CLAIMED',slot};
 const report={status:'REPAIR_SLOT_COMPLETE',version:VERSION,slot,startedAt:now.toISOString(),merge:null,integration:null,noTrading:true};
 const invoke=async fn=>{try{return await fn(db);}catch(e){return {status:'REPAIR_TASK_BLOCKED',reason:/^[A-Z0-9_]+$/.test(e.message)?e.message:'REPAIR_TASK_ERROR'};}};
 // Integrate an already staged proof first. A slow network merge must never
 // starve canonical insertion. No simultaneous queries or downloads.
 if(doIntegrate)report.integration=await invoke(integrate);
 if(doMerge)report.merge=await invoke(merge);
 if([report.integration,report.merge].some(r=>r&&['REPAIR_TASK_BLOCKED','MERGE_BLOCKED'].includes(r.status)))report.status='REPAIR_SLOT_REVIEW';
 await db.query("UPDATE cj_binance_repair_slots SET status=$2,report=$3::jsonb WHERE slot=$1",[slot,report.status,JSON.stringify(report)]);
 return report;
}
