// Explicit operational preflight only; never starts the supervisor or writes a mission.
import {pathToFileURL} from 'node:url';
import pg from 'pg';
import {prepareSegmentMissionPlan} from './historical-segmented-missions.mjs';
import {storageBudget,storageState} from './storage-policy.mjs';

const safeError=e=>typeof e?.message==='string'&&/^[A-Z][A-Z0-9_]{2,80}$/.test(e.message)?e.message:'PREFLIGHT_FAILED';
const blocked=code=>({status:'PREFLIGHT_BLOCKED',code,paidCalls:0,noTrading:true});
export async function runReadOnlyPreflight({env=process.env,Pool=pg.Pool,prepare=prepareSegmentMissionPlan,rss=()=>process.memoryUsage().rss}={}){
 if(!env.DATABASE_URL)return blocked('DATABASE_URL_MISSING');
 if(rss()>=220*1048576)return blocked('PREFLIGHT_MEMORY');
 let pool,client,transaction=false;
 try{
  const budget=storageBudget(env);
  pool=new Pool({connectionString:env.DATABASE_URL,max:1,connectionTimeoutMillis:5000,statement_timeout:15000,application_name:'cj_segment_pilot_readonly'});
  client=await pool.connect();
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  transaction=true;
  await client.query("SET LOCAL lock_timeout = '2s'");
  await client.query("SET LOCAL idle_in_transaction_session_timeout = '30s'");
  const q=await client.query('SELECT pg_database_size(current_database())::bigint AS bytes');
  const storage=storageState(Number(q.rows[0]?.bytes),budget);
  if(storage.warning)return blocked('PREFLIGHT_STORAGE');
  // Only the input gate is enabled in a local object. No inherited mission flags,
  // approval, secrets or process.env mutation reach the existing planner.
  const result=await prepare(client,{symbol:'BTCUSDT',segmentIndex:0,env:{CJ_HISTORICAL_SEGMENTED_INPUT_ENABLED:'1'}});
  return {...result,storage,readOnly:true,paidCalls:0,noTrading:true};
 }catch(e){return blocked(safeError(e));}
 finally{
  if(client){
   if(transaction)try{await client.query('ROLLBACK');}catch{ /* discard connection */ }
   client.release(true);
  }
  if(pool)try{await pool.end();}catch{ /* no credentials in output */ }
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const args=process.argv.slice(2);
 if(args.length===1&&args[0]==='--check-imports'){
  console.log('CJ_SEGMENT_PREFLIGHT '+JSON.stringify({status:'IMPORTS_OK_NO_DB',paidCalls:0}));
 }else if(args.length===1&&args[0]==='--read-only'){
  const r=await runReadOnlyPreflight();
  console.log('CJ_SEGMENT_PREFLIGHT '+JSON.stringify(r));
  if(r.status!=='MISSION_PLAN_PREPARED_NOT_APPROVED')process.exitCode=2;
 }else{console.error('Use --check-imports or --read-only');process.exitCode=2;}
}
