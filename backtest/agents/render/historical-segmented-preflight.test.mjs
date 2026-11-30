import test from 'node:test';
import assert from 'node:assert/strict';
import {runReadOnlyPreflight} from './historical-segmented-preflight.mjs';
function fixture({bytes=1000000,error=null}={}){
 const calls=[];let ended=0,released=0;
 const client={async query(sql){calls.push(sql);if(error&&sql.startsWith('SELECT'))throw Error(error);return {rows:[{bytes}]};},release(destroy){assert.equal(destroy,true);released++;}};
 class Pool{constructor(options){assert.equal(options.max,1);}async connect(){return client;}async end(){ended++;}}
 return {Pool,client,calls,counts:()=>[released,ended]};
}
const env={DATABASE_URL:'postgres://fixture',CJ_ARCHIVE_DISK_BUDGET_BYTES:'10000000',CJ_SEGMENT_STREAM_MISSIONS_ENABLED:'1',CJ_SEGMENT_STREAM_MISSION_APPROVED_SHA:'fixture'};
test('preflight isolates flags and rolls back after proposal',async()=>{
 const f=fixture();
 const r=await runReadOnlyPreflight({env,Pool:f.Pool,rss:()=>0,prepare:async(db,opts)=>{
  assert.equal(db,f.client);assert.deepEqual(opts,{symbol:'BTCUSDT',segmentIndex:0,env:{CJ_HISTORICAL_SEGMENTED_INPUT_ENABLED:'1'}});
  return {status:'MISSION_PLAN_PREPARED_NOT_APPROVED',plan:'fixture'};
 }});
 assert.equal(r.status,'MISSION_PLAN_PREPARED_NOT_APPROVED');assert.equal(r.readOnly,true);assert.equal(r.paidCalls,0);
 assert.match(f.calls[0],/^BEGIN .* READ ONLY$/);assert.equal(f.calls.at(-1),'ROLLBACK');assert.deepEqual(f.counts(),[1,1]);
});
test('preflight preserves incomplete audit and releases the connection',async()=>{
 const f=fixture();const r=await runReadOnlyPreflight({env,Pool:f.Pool,rss:()=>0,prepare:async()=>({status:'SEGMENT_AWAITING_COMPLETE_AUDIT',verifiedUnits:2029,targetUnits:2262})});
 assert.equal(r.status,'SEGMENT_AWAITING_COMPLETE_AUDIT');assert.equal(f.calls.at(-1),'ROLLBACK');assert.deepEqual(f.counts(),[1,1]);
});
test('storage, missing URL and memory block before planner; errors do not leak secrets',async()=>{
 const no=async()=>{assert.fail('planner unexpectedly called');};
 const f=fixture({bytes:7000000});assert.equal((await runReadOnlyPreflight({env,Pool:f.Pool,rss:()=>0,prepare:no})).code,'PREFLIGHT_STORAGE');
 assert.equal(f.calls.at(-1),'ROLLBACK');
 assert.equal((await runReadOnlyPreflight({env:{},prepare:no})).code,'DATABASE_URL_MISSING');
 assert.equal((await runReadOnlyPreflight({env,rss:()=>220*1048576,prepare:no})).code,'PREFLIGHT_MEMORY');
 const bad=fixture({error:'postgres://secret@host'});const r=await runReadOnlyPreflight({env,Pool:bad.Pool,rss:()=>0,prepare:no});
 assert.equal(r.code,'PREFLIGHT_FAILED');assert.equal(bad.calls.at(-1),'ROLLBACK');assert.deepEqual(bad.counts(),[1,1]);
});
