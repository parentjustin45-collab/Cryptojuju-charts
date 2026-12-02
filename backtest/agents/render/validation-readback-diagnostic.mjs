import {createHash} from 'node:crypto';
const sha=x=>createHash('sha256').update(x).digest('hex');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)?x:null;
export function inspectValidationReceipt(p,engineSha){
 const reportHash=typeof p.report==='string'&&sha(p.report)===p.sha,manifestHash=typeof p.manifest==='string'&&sha(p.manifest)===p.manifest_sha;
 let r,f;try{r=JSON.parse(p.report);f=JSON.parse(p.manifest);}catch{}
 const archivedEngineSha=hex(f?.spec?.engineSha);
 const checks={reportHash,manifestHash,freezeLink:!!hex(r?.freezeId)&&r.freezeId===f?.id,noRetuning:r?.noRetuning===true,noPromotion:r?.noPromotion===true,engineMatch:!!archivedEngineSha&&archivedEngineSha===engineSha};
 return {ok:Object.values(checks).every(Boolean),checks,archivedEngineSha,reportSha:hex(p.sha),manifestSha:hex(p.manifest_sha),freezeId:hex(f?.id)};
}

// Exact production receipts observed on 2026-12-02T00:19:12Z. Historical identity, not current-engine equivalence or promotion.
const LEGACY=Object.freeze({
  "CJ_L6_FROZEN_VALIDATION_V1|confluence|1000PEPEUSDT|1d|historical_holdout": {
    "archivedEngineSha": "0b9ae8048a152fe8f05ddf636a8a06a11568f6cb9544ec3dad65313773c811d1",
    "reportSha": "4172d4c5b4d70d1b59a7aa6f76b73bbbdfa557f7282e6b8d1c0117581ba591bc",
    "manifestSha": "1b1940949357d099491404b5780ff2155c25b0214f9e89a51c0d7da51c971b10",
    "freezeId": "c5d9ed5b926cc7ffa01f7f87139204e00c5f91fea1e9cdf2c5fcc7688c0c76cb"
  },
  "CJ_L6_FROZEN_VALIDATION_V1|confluence|BTCUSDT|1d|binance_transfer": {
    "archivedEngineSha": "0b9ae8048a152fe8f05ddf636a8a06a11568f6cb9544ec3dad65313773c811d1",
    "reportSha": "5821e7251fcdbc3cc6a33c7c3c537dd2056295540f43f85ddd60aeada4de9c18",
    "manifestSha": "88e1225b5fde41b7c2093555523e4a10558099512a5135c212ee3ab9b7ab42ef",
    "freezeId": "ee9fb2980982626fa24f396e0a2d3b3b1fbaa0d6870f9500cc4c39b549814f60"
  },
  "CJ_L6_FROZEN_VALIDATION_V1|confluence|BTCUSDT|1d|historical_holdout": {
    "archivedEngineSha": "0b9ae8048a152fe8f05ddf636a8a06a11568f6cb9544ec3dad65313773c811d1",
    "reportSha": "9a30735391b1eddd264591f8a03c79031f7fcb38092d0e9c995d9342286f2206",
    "manifestSha": "94334bf2cdc6f6958cc38dcae2d2b2d67d910a89656da1b3195a72b6f411096b",
    "freezeId": "e3fbe573794a909f96df21bed5d5f48e4051d08a9abfa1dc471e12aa656a0e1d"
  },
  "CJ_L6_FROZEN_VALIDATION_V1|confluence|BTCUSDT|4h|historical_holdout": {
    "archivedEngineSha": "0b9ae8048a152fe8f05ddf636a8a06a11568f6cb9544ec3dad65313773c811d1",
    "reportSha": "36afe87c0326e937e0b761f73fc12ce9a50dfd14c20a6fa776cb06778499dc9f",
    "manifestSha": "807739daf8e6557a47bbda2ce8ead481fd90ad85c25b1e090506cdfb66ac717c",
    "freezeId": "ebbe99aec96c1fd6ad9d3746510251940eb5acd8b71ab372d41904955e2c0156"
  },
  "CJ_L6_FROZEN_VALIDATION_V1|confluence|BTCUSDT|4h|older_reserved": {
    "archivedEngineSha": "0b9ae8048a152fe8f05ddf636a8a06a11568f6cb9544ec3dad65313773c811d1",
    "reportSha": "fc6c357872d8748081cae1e05cac8708f298e7cc4c6694904a2bf1df66f397d0",
    "manifestSha": "d5788ccca3f02f9208b31962edcf8b81eaaffe2a14a7e4a3531160ca056c6474",
    "freezeId": "df80e0108f2325e2e3be63ffbea1547b9338916759c544c37cbe93482ded3f9e"
  },
  "CJ_L6_FROZEN_VALIDATION_V1|confluence|ETHUSDT|1d|historical_holdout": {
    "archivedEngineSha": "0b9ae8048a152fe8f05ddf636a8a06a11568f6cb9544ec3dad65313773c811d1",
    "reportSha": "d1278111bb10157b1cfcc748e285fa0799bcb8c52552658f5decec88e94074b7",
    "manifestSha": "da30fb1b522e367155d77b27d003f3a1c95d6eb41e8801feb61d3572e27f344f",
    "freezeId": "f7c37e07031d972bf5916a0b3abd99640a76d5e72a025f2ab7a45bc8726bc39b"
  },
  "CJ_L6_FROZEN_VALIDATION_V1|confluence|SOLUSDT|1d|historical_holdout": {
    "archivedEngineSha": "0b9ae8048a152fe8f05ddf636a8a06a11568f6cb9544ec3dad65313773c811d1",
    "reportSha": "76c222d9e74d1292de3a74e0611b56f0ff324dc6e0bb0efc3d5c29a8ee9905d0",
    "manifestSha": "ea5df0b14ced21665dc8b15281071ca16efc2849e36869441d810891473ae81e",
    "freezeId": "8fbbd8a21f79a8f77be45d1b07d12a0b92fa3f377d67bfb6abfbb31413104788"
  },
  "CJ_L6_FROZEN_VALIDATION_V1|indicator|1000PEPEUSDT|4h|historical_holdout": {
    "archivedEngineSha": "0b9ae8048a152fe8f05ddf636a8a06a11568f6cb9544ec3dad65313773c811d1",
    "reportSha": "ab16036662105dd86eb9590e6514da3acf1ed2bf7375c82025199b2c614e4cea",
    "manifestSha": "e2df25192e9bd297c2aee96043de512e2ce7268ce787e6f16fbecb09f83696d8",
    "freezeId": "5eb9ceb92476b6764320a80ed154ffdf29bc3241832decd97892194336b09720"
  }
});
export function classifyValidationReceipt(caseId,p,engineSha){
 const d=inspectValidationReceipt(p,engineSha);
 if(d.ok)return {...d,accepted:true,mode:'CURRENT_ENGINE'};
 const known=LEGACY[caseId];
 const intact=Object.entries(d.checks).every(([k,v])=>k==='engineMatch'||v===true);
 const archived=!!known&&intact&&Object.entries(known).every(([k,v])=>d[k]===v);
 return {...d,accepted:archived,mode:archived?'EXACT_ARCHIVED_ENGINE_RECEIPT':'REJECTED'};
}
