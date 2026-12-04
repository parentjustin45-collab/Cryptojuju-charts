import {planArchives,EXPANSION_PROTOCOL,downloadArchiveBytes} from './binance-library.mjs';
import {parseCompositeSource,dailyJob,mergeRows} from './binance-gap-merge.mjs';
const jobs=planArchives(EXPANSION_PROTOCOL).filter(j=>j.symbol==='XRPUSDT'&&j.timeframe==='15m'&&/2022-(02|04)\.zip$/.test(j.key));
if(jobs.length!==2||jobs.reduce((n,j)=>n+j.bars,0)!==5568)throw Error('XRP_SCOPE');
const inspect=async j=>{const a=await downloadArchiveBytes(j),b=await downloadArchiveBytes(j);if(a.digest!==b.digest||!a.zip.equals(b.zip))throw Error('SOURCE_NOT_STABLE');return {digest:a.digest,...parseCompositeSource(j,a)}};
for(const j of jobs){
 try{
 const monthly=await inspect(j),daily=[],evidence=[];
 for(const date of monthly.check.missingDays.slice(0,3)){
  const job=dailyJob(j,date);
  try{const d=await inspect(job);evidence.push({date,key:job.key,sha:d.digest,missing:d.check.missing,valid:d.check.validTarget});if(!d.check.missing.length)daily.push({job,rows:d.rows});}
  catch(e){evidence.push({date,key:job.key,error:String(e.message).slice(0,120)});}
 }
 let merge=null,reason=null;try{const m=mergeRows(j,monthly.rows,daily);merge={bars:m.rows.length,recovered:m.recoveredBars,sequenceSha256:m.sequenceSha256}}catch(e){reason=e.message}
 console.log('CJ_XRP_ARCHIVE_DIAGNOSTIC '+JSON.stringify({key:j.key,expected:j.bars,monthlySha:monthly.digest,valid:monthly.check.validTarget,missingDays:monthly.check.missingDays,daily:evidence,merge,reason,noCanonicalWrites:true,noRetryReset:true}));
 }catch(e){console.log('CJ_XRP_ARCHIVE_DIAGNOSTIC '+JSON.stringify({key:j.key,error:String(e.message).slice(0,160),noCanonicalWrites:true}));}
}
