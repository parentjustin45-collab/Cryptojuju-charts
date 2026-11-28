import test from 'node:test';
import assert from 'node:assert/strict';
import {describeRead,diagnoseWindow} from './older-history-diagnostic.mjs';
const step=3600000,start=Date.UTC(2024,6,1),j={symbol:'1000PEPEUSDT',timeframe:'1h',startMs:start,endMs:start+480*step,bars:480};
function sample({gap=false,invalid=false}={}){
 const rawRows=Array.from({length:483},(_,i)=>({time:start+(i-3)*step,open:10,high:11,low:9,close:10,volume:1}));if(gap)rawRows.splice(30,1);if(invalid)rawRows[40].close=20;
 return {status:gap||invalid?'BLOCKED':'DATA_READY_FOR_RESEARCH_ONLY',historyWindow:{startTime:start,endTime:j.endMs,intervalMs:step},provenance:{anchorBars:3,rawSha256:'x'},rawRows,requests:[]};
}
test('diagnostic separates missing timestamps from invalid raw OHLC',()=>{const a=describeRead(sample({gap:true,invalid:true}));assert.equal(a.missing.length,1);assert.equal(a.missing[0].time,start+27*step);assert.equal(a.rawInvalid.length,1);assert.ok(a.normalizationIssues.length);});
test('same missing timestamp in two pagination layouts remains blocked',async()=>{const sizes=[];const d=await diagnoseWindow(j,{fetchWindow:async o=>{sizes.push(o.pageBars);return sample({gap:true});}});assert.deepEqual(sizes,[150,75]);assert.equal(d.classification,'SAME_MISSING_TIMESTAMPS_IN_BOTH_LAYOUTS');});
test('alternate pagination ready requires new double read, not an automatic acceptance',async()=>{const d=await diagnoseWindow(j,{fetchWindow:async o=>sample({gap:o.pageBars===150})});assert.equal(d.classification,'ALTERNATE_PAGE_LAYOUT_READY_REQUIRES_DOUBLE_READ');await assert.rejects(diagnoseWindow({...j,symbol:'BTCUSDT'}),/PEPE_DIAGNOSTIC_SCOPE/);});
