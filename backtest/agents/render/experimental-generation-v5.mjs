/* CJ experimental generation V5. Research-only prototype, no production hook.
 * Closed-candle, bounded policy layer over pinned frozen streams. No training or holdout data read here.
 * Cipher and Frank warnings are distinct display/research channels, not extra trading entries.
 */
import {createFrozenStream} from './streaming-frozen.mjs';
export const SPEC=Object.freeze({id:'CJ_EXPERIMENTAL_GENERATION_V5_20261207',sourcePin:'ee1a89d47c58b034ed1bf709875870371e9bbca0',noPromotion:true,noTrading:true,trainingSource:'approved Bitunix training partition only',holdout:'existing prospective protocol immutable; new prospective protocol must be frozen after development',status:'PROTOTYPE_ONLY'});
export function createExperimentalPolicy(){
  let previousTime=null,index=0,vectorDirection=null,vectorPending=null,momentumPending=null,speedLast=null;
  const channels=["vector","momentum","speed","cipher","frank_divergence","frank_cross"];
  const keys=["vector|v5","momentum|v5","speed|v5","cipher|v5","frank_divergence|v5","frank_cross|original"];
  const insist=(v,m)=>{if(!v)throw Error(m)};
  const copy=e=>({...e});
  const direction=e=>e.side==="long"?1:-1;
  const valid=e=>e&&["long","short"].includes(e.side)&&typeof e.tag==="string";
  const confirm=(p,b)=>p&&p.index===index-1&&(p.side==="long"?b.close>p.high:b.close<p.low);
  const advance=(events,bar)=>{
    insist(Number.isSafeInteger(bar.time)&&(previousTime===null||bar.time>previousTime)&&[bar.high,bar.low,bar.close].every(Number.isFinite)&&bar.low>0&&bar.high>=bar.close&&bar.low<=bar.close,"INVALID_CLOSED_BAR");
    for(const k of [...channels.map(c=>c+"|original"),"vector|v3","momentum|v2","speed|v2","cipher|v3","frank_divergence|v3"])
      insist(Array.isArray(events[k])&&events[k].every(e=>valid(e)&&e.time===bar.time),"INVALID_EVENT_STREAM_"+k);
    const out=Object.fromEntries(keys.map(k=>[k,[]]));
    const alerts={"cipher|v5":[],"frank_divergence|v5":[]};
    const base=c=>events[c+"|original"];
    const pending=(e)=>({side:e.side,high:bar.high,low:bar.low,index});
    const emitVector=(e)=>{if(e.side!==vectorDirection){out["vector|v5"].push(copy(e));vectorDirection=e.side;}};
    // Normal events take precedence. A new directional exception must break
    // the warning candle's extreme at the following close; otherwise expire.
    for(const e of base("vector"))emitVector(e);
    if(!base("vector").length&&confirm(vectorPending,bar))emitVector({time:bar.time,side:vectorPending.side,tag:"vector_v5_confirmed_exception"});
    vectorPending=null;
    if(!base("vector").length){const e=events["vector|v3"].find(e=>e.side!==vectorDirection);if(e)vectorPending=pending(e);}
    out["momentum|v5"]=base("momentum").map(copy);
    if(!base("momentum").length&&confirm(momentumPending,bar))out["momentum|v5"].push({time:bar.time,side:momentumPending.side,tag:"momentum_v5_confirmed_exception"});
    momentumPending=null;
    if(!base("momentum").length&&events["momentum|v2"].length===1)momentumPending=pending(events["momentum|v2"][0]);
    // Independent cooldown state: an adjacent same-side Mid->High escalation
    // is retained; other adjacent repeats are filtered. Compare against V2.
    for(const e of base("speed")){
      const adjacent=speedLast&&speedLast.side===e.side&&index-speedLast.index===1;
      const escalation=adjacent&&speedLast.tag.endsWith("Mid")&&e.tag.endsWith("High");
      if(!adjacent||escalation){out["speed|v5"].push(copy(e));speedLast={index,side:e.side,tag:e.tag};}
    }
    // Warnings are not executable events. Original confirmation stream retained
    // exactly; no replacement, no future candle consulted, no duplicate trade.
    out["cipher|v5"]=base("cipher").map(copy);
    out["frank_divergence|v5"]=base("frank_divergence").map(copy);
    out["frank_cross|original"]=base("frank_cross").map(copy);
    alerts["cipher|v5"]=events["cipher|v3"].filter(e=>e.tag==="cipher_prealert").map(copy);
    alerts["frank_divergence|v5"]=events["frank_divergence|v3"].filter(e=>e.tag.startsWith("prealert_")).map(copy);
    previousTime=bar.time;index++;
    return {events:out,alerts};
  };
  return {consume:advance};
}
export function createExperimentalStream(config){const frozen=createFrozenStream(config),policy=createExperimentalPolicy();return {consume(b){return policy.consume(frozen.consume(b),b);},finish(){return {protocol:SPEC.id,source:frozen.finish(),noPromotion:true,noTrading:true};}};}
export function selfTest(){
 const assert=(x,m)=>{if(!x)throw Error("TEST_"+m)};
 const keys=["vector|original","momentum|original","speed|original","cipher|original","frank_divergence|original","frank_cross|original","vector|v3","momentum|v2","speed|v2","cipher|v3","frank_divergence|v3"];
 const input=(time,signals={})=>Object.fromEntries(keys.map(k=>[k,(signals[k]||[]).map(([side,tag])=>({time,side,tag}))]));
 const fixture=[
 [100,100,102,99,{"vector|v3":[["long","vector_v11"]],"momentum|v2":[["long","momentum_fusion"]],"speed|original":[["long","bullMid"]],"cipher|v3":[["long","cipher_prealert"]],"frank_divergence|v3":[["short","prealert_R-"]]}],
 [200,103,104,101,{"speed|original":[["long","bullHigh"]],"cipher|original":[["long","cj_cipher_wt"]],"frank_divergence|original":[["short","R-"]],"frank_cross|original":[["short","frank_cross_webapp"]]}],
 [300,103,105,102,{"speed|original":[["long","bullHigh"]],"vector|v3":[["short","vector_v11"]],"momentum|v2":[["short","momentum_fusion"]]}],
 [400,104,106,101,{"speed|original":[["long","bullMid"]]}],
 [500,99,104,98,{}],
 [600,98,101,96,{"vector|original":[["short","vector_v11"]],"momentum|original":[["short","momentum_fusion"]]}]
 ];
 const run=rows=>{const p=createExperimentalPolicy();return rows.map(([time,close,high,low,signals])=>p.consume(input(time,signals),{time,close,high,low}));};
 const a=run(fixture),ev=(i,k)=>a[i].events[k];
 assert(!ev(0,"vector|v5").length&&!ev(0,"momentum|v5").length,"WAIT_FOR_CONFIRMATION");
 assert(ev(1,"vector|v5")[0]?.time===200&&ev(1,"momentum|v5")[0]?.time===200,"NEXT_CLOSE_ONLY");
 assert(ev(0,"speed|v5").length===1&&ev(1,"speed|v5").length===1&&!ev(2,"speed|v5").length&&ev(3,"speed|v5").length===1,"SPEED_ESCALATION");
 assert(!ev(0,"cipher|v5").length&&a[0].alerts["cipher|v5"].length===1&&ev(1,"cipher|v5")[0]?.tag==="cj_cipher_wt","CIPHER_SEPARATION");
 assert(!ev(0,"frank_divergence|v5").length&&a[0].alerts["frank_divergence|v5"].length===1&&ev(1,"frank_divergence|v5")[0]?.tag==="R-"&&ev(1,"frank_cross|original").length===1,"FRANK_SEPARATION");
 assert(!ev(3,"vector|v5").length&&!ev(4,"vector|v5").length&&!ev(3,"momentum|v5").length&&!ev(4,"momentum|v5").length,"EXPIRE_WARNING");
 assert(ev(5,"vector|v5")[0]?.tag==="vector_v11"&&ev(5,"momentum|v5")[0]?.tag==="momentum_fusion","BASELINE_PRIORITY");
 for(let n=1;n<=fixture.length;n++)assert(JSON.stringify(run(fixture.slice(0,n)))===JSON.stringify(a.slice(0,n)),"PREFIX_"+n);
 const p=createExperimentalPolicy();p.consume(input(100),{time:100,close:100,high:102,low:99});let rejected=false;try{p.consume(input(100),{time:100,close:100,high:102,low:99});}catch{rejected=true;}assert(rejected,"REJECT_DUPLICATE");
 return {status:"SYNTHETIC_POLICY_TESTS_PASSED",assertions:14,fixtureBars:6,prefixChecks:6,noMarketData:true,noPromotion:true};
}
