/* Private local read-only refresh. Never run in browser or Render server.
 * Token comes from operator environment; never logged or stored.
 * Only existing log reports are read, no service/DB writes or agent actions. */
import {operatorSnapshot,renderOperatorHtml} from './operator-control-center.mjs';
import {writeFile,rename,unlink,mkdir,stat} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {resolve,dirname,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
const need=(x,m)=>{if(!x)throw Error(m)};
const FOREMAN='CJ_L6_FOREMAN',AUDIT='CJ_HISTORICAL_INTEGRITY_AUDIT';
const MAX_BODY=512*1024,MAX_LOGS=30;
const allowedStatus={ [FOREMAN]:new Set(['FOREMAN_OBSERVATION_VERIFIED']), [AUDIT]:new Set(['AUDIT_IN_PROGRESS','AUDIT_REVIEW_REQUIRED','AUDIT_FROZEN_SCOPE_VERIFIED']) };
async function readBounded(response){
 need(response.ok,'RENDER_LOGS_HTTP_'+response.status);
 need(response.body?.getReader,'RENDER_LOGS_BODY');
 const reader=response.body.getReader(),chunks=[];let n=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;need(n<=MAX_BODY,'RENDER_LOGS_SIZE');chunks.push(Buffer.from(value));}}
 finally{try{await reader.cancel();}catch{}reader.releaseLock();}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export async function latestObservation({token,ownerId,serviceId,prefix,now,fetchImpl=fetch}){
 need(typeof token==='string'&&token.length>0&&token.length<=512&&/^[a-zA-Z0-9_.-]+$/.test(token),'RENDER_TOKEN_REQUIRED');
 need(/^tea-[a-z0-9]+$/.test(ownerId)&&/^srv-[a-z0-9]+$/.test(serviceId)&&Object.hasOwn(allowedStatus,prefix),'RENDER_LOG_SCOPE');
 const url=new URL('https://api.render.com/v1/logs');
 for(const [k,v] of Object.entries({ownerId,resource:serviceId,text:prefix,startTime:new Date(now-3600000).toISOString(),endTime:new Date(now).toISOString(),direction:'backward',limit:String(MAX_LOGS)}))url.searchParams.set(k,v);
 const response=await fetchImpl(url,{method:'GET',headers:{Authorization:'Bearer '+token,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(10000)});
 const payload=await readBounded(response);need(Array.isArray(payload.logs)&&payload.logs.length<=MAX_LOGS,'RENDER_LOGS_FORMAT');
 const rows=payload.logs.filter(l=>typeof l.message==='string'&&l.message.startsWith(prefix+' ')&&Number.isFinite(Date.parse(l.timestamp))&&Date.parse(l.timestamp)<=now&&Date.parse(l.timestamp)>=now-3600000&&Array.isArray(l.labels)&&l.labels.some(t=>t.name==='resource'&&t.value===serviceId)).sort((a,b)=>Date.parse(b.timestamp)-Date.parse(a.timestamp));
 for(const l of rows){
  let report;try{report=JSON.parse(l.message.slice(prefix.length+1));}catch{throw Error('RENDER_LOGS_JSON');}
  if(allowedStatus[prefix].has(report.status))return {report,observedAt:l.timestamp};
 }
 return null;
}
export async function refreshSnapshot({token,ownerId,serviceId,now=Date.now(),fetchImpl=fetch}){
 const base={token,ownerId,serviceId,now,fetchImpl};
 const [f,a]=await Promise.all([latestObservation({...base,prefix:FOREMAN}),latestObservation({...base,prefix:AUDIT})]);
 need(f,'FOREMAN_REPORT_UNAVAILABLE');
 const snapshot=operatorSnapshot({foreman:f.report,foremanObservedAt:f.observedAt,audit:a?.report??null,auditObservedAt:a?.observedAt??null},{now});
 return {snapshot,html:renderOperatorHtml(snapshot)};
}
export async function publishPrivateHtml(output,html){
 const target=resolve(output),dir=dirname(target);
 need(basename(target)==='atelier.html','OUTPUT_NAME');
 await mkdir(dir,{recursive:true,mode:0o700});
 const info=await stat(dir);
 need(info.isDirectory()&&(process.platform==='win32'||(info.mode&0o077)===0),'OUTPUT_DIRECTORY_NOT_PRIVATE');
 const tmp=target+'.'+randomUUID()+'.tmp';
 try{await writeFile(tmp,html,{flag:'wx',mode:0o600});await rename(tmp,target);}
 finally{try{await unlink(tmp);}catch{}}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const args=process.argv.slice(2),watch=args[0]==='--watch',output=watch?args[1]:args[0];
 const run=async()=>{
  const {html}=await refreshSnapshot({token:process.env.CJ_RENDER_LOG_TOKEN,ownerId:process.env.CJ_RENDER_WORKSPACE_ID,serviceId:process.env.CJ_RENDER_SERVICE_ID});
  await publishPrivateHtml(output,html);console.log('CJ_OPERATOR_REFRESH_OK');
 };
 if(!output||args.length!==(watch?2:1)){console.error('USAGE: [--watch] PRIVATE_DIRECTORY/atelier.html');process.exitCode=2;}
 else{do{try{await run();}catch(e){console.error('CJ_OPERATOR_REFRESH_FAILED '+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'READ_OR_WRITE_FAILED'));if(!watch){process.exitCode=2;break;}}
 if(watch)await sleep(300000);
 }while(watch);}
}
