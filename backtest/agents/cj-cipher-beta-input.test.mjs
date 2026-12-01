import test from 'node:test';
import assert from 'node:assert/strict';
import {cipherVerifiedSnapshot,cipherChartRows,CIPHER_BETA_STEPS} from './cj-cipher-beta-input.mjs';
import {calculateCjCipherWaveTrend} from './cj-cipher-wavetrend-v1.mjs';
for(const [tf,step] of Object.entries(CIPHER_BETA_STEPS)){
 test(tf+' verified closed prefix is byte-identical to original calculation',()=>{
  const start=Math.floor(Date.UTC(2026,9,1)/1000/step)*step;
  const chart=Array.from({length:101},(_,i)=>{const p=100+Math.sin(i/5)*10;return {time:start+i*step,open:p,high:p+1,low:p-1,close:p,volume:10}});
  const at=chart.at(-1).time*1000+500,prep={audited:true,status:'CLEAN_RAW',data:chart};
  const verified=cipherVerifiedSnapshot(prep,tf,at);
  assert.equal(verified.length,100);
  const output=cipherChartRows(chart,verified,tf,at);
  assert.deepEqual(output.rows,calculateCjCipherWaveTrend(chart.slice(0,-1)));
  assert.ok(output.rows.some(x=>x.bullSignal));assert.ok(output.rows.some(x=>x.bearSignal));
  const changed=chart.map(b=>({...b}));changed[100].close+=.5;
  assert.deepEqual(cipherChartRows(changed,verified,tf,at),output);
  const next=at+step*1000;
  assert.equal(cipherChartRows(chart,verified,tf,next).pending,1);
  assert.deepEqual(cipherChartRows(chart,verified,tf,next).rows,output.rows);
  const updated=cipherVerifiedSnapshot(prep,tf,next);
  assert.deepEqual(cipherChartRows(chart,updated,tf,next).rows,calculateCjCipherWaveTrend(chart));
  changed[30].close+=.5;
  assert.equal(cipherChartRows(changed,verified,tf,at).rows.length,30);
  const gap=chart.filter((_,i)=>i!==20);
  assert.equal(cipherChartRows(gap,verified,tf,at).rows.length,20);
  assert.equal(cipherVerifiedSnapshot({...prep,status:'BLOCKED'},tf,at).length,0);
  assert.equal(cipherVerifiedSnapshot({...prep,audited:false},tf,at).length,0);
  assert.equal(cipherVerifiedSnapshot(prep,'5m',at).length,0);
  chart[0].open+=.1;assert.notEqual(chart[0].open,verified[0].open);
 });
}
