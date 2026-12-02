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
