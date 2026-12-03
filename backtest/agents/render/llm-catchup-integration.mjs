import pg from 'pg';import assert from 'node:assert/strict';import {initializeLlm,reserveAttempt,CATCHUP_BUDGET_MICROS,CATCHUP_CREDIT_GUARD_MICROS,readCatchupCounts,RESERVE_MICRO_USD} from './llm-research.mjs';
import {budgetState} from './level6-foreman.mjs';
const db=new pg.Pool({connectionString:process.env.CJ_TEST_POSTGRES_URL,max:8});
const packet=i=>({source:'Bitunix',channel:i%3===0?'foreman':'vector',parentId:String(i).padStart(64,'0'),evidence:[]});
try{
 await initializeLlm(db);
 await db.query("CREATE TABLE cj_autonomous_experiments(id char(64) PRIMARY KEY,status text);CREATE TABLE cj_adaptive_research(id char(64) PRIMARY KEY,parent_id char(64),status text)");
 await db.query("INSERT INTO cj_autonomous_experiments VALUES($1,'COMPLETED')",[String(999).padStart(64,'0')]);
 await db.query("INSERT INTO cj_adaptive_research VALUES($1,$2,'COMPLETED')",[String(998).padStart(64,'0'),String(999).padStart(64,'0')]);
 const reserve=i=>reserveAttempt(db,packet(i),CATCHUP_BUDGET_MICROS);
 const dupe=await Promise.all([reserve(1),reserve(1)]);assert.equal(dupe.filter(x=>x.status==='RESERVED').length,1);assert.equal(dupe.filter(x=>x.status==='ALREADY_ATTEMPTED').length,1);
 const batch=await Promise.all(Array.from({length:20},(_,i)=>reserve(i+2)));assert.equal(batch.filter(x=>x.status==='RESERVED').length,11);assert.equal(batch.filter(x=>x.status==='BUDGET_LIMIT').length,9);
 let q=await db.query("SELECT count(*)::int AS n,sum(reserved_micros)::int AS cost FROM cj_llm_research_attempts");assert.deepEqual(q.rows[0],{n:12,cost:12*RESERVE_MICRO_USD});
 assert.equal((await reserve(100)).status,'BUDGET_LIMIT');
 await db.query("UPDATE cj_llm_research_attempts SET created_at=(date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')-interval '1 second'");
 await db.query("UPDATE cj_adaptive_research SET status='PENDING'");
 const steady=await Promise.all(Array.from({length:12},(_,i)=>reserve(100+i)));assert.equal(steady.filter(x=>x.status==='RESERVED').length,8);assert.equal(steady.filter(x=>x.status==='BUDGET_LIMIT').length,4);
 await db.query("UPDATE cj_llm_research_attempts SET reserved_micros=$1,created_at=now() WHERE parent_id=$2",[CATCHUP_CREDIT_GUARD_MICROS,String(1).padStart(64,'0')]);
 const c=await readCatchupCounts(db);assert.ok(c.catchupReserved>=CATCHUP_CREDIT_GUARD_MICROS);assert.equal((await reserve(500)).status,'BUDGET_LIMIT');
 assert.equal(budgetState({daily:0,monthly:0,budgetMicros:CATCHUP_BUDGET_MICROS,configured:true,...c}).availableReservations,0);
 console.log('CJ_CATCHUP_PG PASS shared concurrent 12/day, steady 8/day, duplicate rejected, cumulative credit guard, zero paid calls');
}finally{await db.end();}
