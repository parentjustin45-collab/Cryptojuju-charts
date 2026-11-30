import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {buildAdmissionMatrix,detailRoute} from './historical-admission-matrix.mjs';
test('exact frozen audit plan, 50 distinct market cases, no activation or implicit Binance tick',async()=>{
 const m=await buildAdmissionMatrix();
 assert.equal(m.auditPlanSha256,'c2119ad6500c28817d5d59635c95628f524eeb86b8c73bf9f32f82ba223595dd');
 assert.equal(m.auditUnits,2262);assert.equal(m.targetBars,2021474);assert.equal(m.rows.length,50);
 assert.equal(new Set(m.rows.map(r=>[r.exchange,r.symbol,r.timeframe].join('|'))).size,50);
 assert.deepEqual([1,2,3,4].map(s=>m.rows.filter(r=>r.stage===s).length),[1,4,20,25]);
 assert.equal(m.rows.filter(r=>r.eligibleForCurrentPilot).length,1);
 assert.ok(m.rows.every(r=>r.admission==='NOT_APPROVED_REQUIRES_VERIFIED_MANIFEST'&&!r.nativeHistoricalTickVerified&&r.maximumContinuousDetailRoute!=='EXCEEDS_TESTED_CAPACITY'));
 assert.equal(m.rows.filter(r=>r.exchange==='BINANCE_UM').reduce((n,r)=>n+r.targetBars,0),1280806);
 assert.equal(m.rows.find(r=>r.exchange==='BINANCE_UM'&&r.symbol==='BTCUSDT'&&r.timeframe==='15m').targetBars,175296);
 assert.ok(m.rows.filter(r=>r.exchange==='BINANCE_UM').every(r=>r.precisionPolicy.includes('NOT_NATIVE_TICK')));
 assert.equal(m.noExecution,true);assert.equal(m.noTrainingExport,true);
 const {matrixSha256,...body}=m;assert.equal(matrixSha256,createHash('sha256').update(JSON.stringify(body)).digest('hex'));
 console.log('CJ_ADMISSION_MATRIX_SUMMARY '+JSON.stringify({sha:matrixSha256,stages:[1,2,3,4].map(stage=>({stage,cases:m.rows.filter(r=>r.stage===stage).length,bars:m.rows.filter(r=>r.stage===stage).reduce((n,r)=>n+r.targetBars,0)})),routes:Object.fromEntries(['SHORT_V1','LONG_V2','INSUFFICIENT_CONTEXT','EXCEEDS_TESTED_CAPACITY'].map(k=>[k,m.rows.filter(r=>r.maximumContinuousDetailRoute===k).length])),gzipScenarioBytes:m.rows.reduce((n,r)=>n+r.estimateGzipBytes,0),btc:m.rows.filter(r=>r.symbol==='BTCUSDT').map(({exchange,timeframe,targetBars,maximumContinuousDetailRoute})=>({exchange,timeframe,targetBars,maximumContinuousDetailRoute}))}));
});
test('exact context and capacity boundaries fail closed',()=>{
 assert.equal(detailRoute(510),'INSUFFICIENT_CONTEXT');assert.equal(detailRoute(511),'SHORT_V1');assert.equal(detailRoute(2500),'SHORT_V1');assert.equal(detailRoute(2501),'LONG_V2');assert.equal(detailRoute(200000),'LONG_V2');assert.equal(detailRoute(200001),'EXCEEDS_TESTED_CAPACITY');assert.throws(()=>detailRoute(0),/ADMISSION_BARS/);
});
