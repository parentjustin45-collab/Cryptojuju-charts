import {createHash} from 'node:crypto';import {execFileSync} from 'node:child_process';
const sha=x=>createHash('sha256').update(x).digest('hex');
const files=['level6-validation.mjs','level6-confluence.mjs','autonomous-rule-candidates.mjs','historical-single-change-experiments.mjs','state-pivot-observer.mjs','../../vector-ait-v1.mjs','../../momentum-fusion-v1.mjs','../../speed-candle-v3.mjs','../cj-cipher-wavetrend-v1.mjs','../frank-test-v22-research.mjs'].map(x=>new URL(x,'file:///backtest/agents/render/').pathname.slice(1));
for(const ref of ['3823159113a1e923987f75c734f6b2eb0a57c7f1','4dc1ba9a0743e5288ba06bc465fab5d1347c9495','HEAD']){
 const hashes=files.map(p=>sha(execFileSync('git',['show',ref+':'+p])));
 console.log('CJ_VALIDATION_ENGINE_FINGERPRINT '+JSON.stringify({ref,engineSha:sha(JSON.stringify(hashes)),files:files.map((p,i)=>({path:p,sha:hashes[i]}))}));
}
