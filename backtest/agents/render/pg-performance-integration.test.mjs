import test from 'node:test';import assert from 'node:assert/strict';import pg from 'pg';import {observePool,observePhase} from './pg-performance-observation.mjs';
test('real PostgreSQL: transactions, rollback, release, return values and metrics', {skip:!process.env.CJ_TEST_POSTGRES_URL}, async()=>{
 const raw=new pg.Pool({connectionString:process.env.CJ_TEST_POSTGRES_URL,max:1}),db=observePool(raw),logs=[],orig=console.log;console.log=x=>logs.push(x);
 try{await observePhase('SEGMENT_DETAIL_ARCHIVE',async()=>{const c=await db.connect();try{await c.query('BEGIN');await c.query('CREATE TEMP TABLE cj_perf_test (v int)');await c.query('INSERT INTO cj_perf_test VALUES ($1)',[7]);assert.equal((await c.query('SELECT v FROM cj_perf_test')).rows[0].v,7);await c.query('ROLLBACK')}finally{c.release()}assert.equal((await db.query('SELECT 1 AS n')).rows[0].n,1);});
 const end=JSON.parse(logs.at(-1).slice(logs.at(-1).indexOf('{')));assert.equal(end.queryCount,6);assert.equal(end.failedQueries,0);assert.ok(end.groups.some(g=>g.operation==='INSERT:cj_perf_test'));
 }finally{console.log=orig;await db.end()}
});