// Bounded opt-in acceptance, no public audit route or persisted credential.
import {randomBytes,createHash} from 'node:crypto';
import {makeBitunixFetchPage} from '../backtest/bitunix-adapter.mjs';
import {normalizeBitunixOpenEnvelope} from '../backtest/ohlc-bitunix-open-envelope.mjs';
import {calculateCjCipherWaveTrend} from '../backtest/agents/cj-cipher-wavetrend-v1.mjs';
const need=(x,code)=>{if(!x)throw Error(code)};
const allowed=new Set(['HOSTED_HEALTH','AUTH_HTML','AUTH_ASSETS','AUTH_SCOPE','AUTH_EDGE','MARKET_HTTP','MARKET_PAYLOAD','MARKET_LENGTH','MARKET_CONTIGUITY','MARKET_ENVELOPE','CIPHER_CALC','REVOKE','DEADLINE']);
export async function hostedOperatorAcceptance({accounts,host,until,fetchImpl=fetch,clock=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms))}){
 if(!Number.isFinite(until)||until<=clock()||until-clock()>600000)return {status:'INACTIVE'};
 const id='audit-'+randomBytes(8).toString('hex'),token=randomBytes(32).toString('base64url'),hash=createHash('sha256').update(token).digest();
 const auth='Basic '+Buffer.from(id+':'+token).toString('base64');
 const base='https://'+host,proof={status:'FAIL',externalHttps:true,ephemeral:true,marketCalls:0};
 const request=async(path,opts={},withAuth=true)=>{
  need(clock()<until,'DEADLINE');
  return fetchImpl(base+path,{redirect:'error',signal:AbortSignal.timeout(15000),...opts,headers:{...(withAuth?{authorization:auth}:{}),...opts.headers}});
 };
 const target=(path,params={})=>'/api/bitunix/proxy?url='+encodeURIComponent('https://fapi.bitunix.com/api/v1/futures/market/'+path+(Object.keys(params).length?'?'+new URLSearchParams(params):''));
 accounts.set(id,hash);
 try{
  let ready=false;
  for(let i=0;i<5;i++){
   try{const h=await request('/healthz',{},false);ready=h.ok&&(await h.json()).status==='online';if(ready)break;}catch{}
   if(i<4)await sleep(3000);
  }
  need(ready,'HOSTED_HEALTH');
  // Render may route healthz to the previous instance during rollout.
  // The ephemeral account can authenticate only on this new instance.
  let authenticated=false,authStatus=0;
  for(let i=0;i<8;i++){
   const page=await request('/');authStatus=page.status;
   if(page.status===200){authenticated=page.headers.get('content-security-policy')?.includes("frame-ancestors 'none'")&&(await page.text()).includes('const CRYPTOJUJU_API=location.origin;');break;}
   await page.arrayBuffer();
   if(![401,502,503].includes(authStatus))break;
   if(i<7)await sleep(3000);
  }
  proof.authStatus=authStatus;
  need(authenticated,'AUTH_HTML');
  for(const p of ['/assets/lightweight-charts.js','/backtest/agents/cj-cipher-beta-input.mjs','/backtest/agents/cj-cipher-wavetrend-v1.mjs']){const a=await request(p);need(a.status===200&&a.headers.get('content-type')?.includes('javascript'),'AUTH_ASSETS');await a.arrayBuffer();}
  for(const p of ['/api/agents/status','/CRYPTOJUJU_MASTER_PROGRESS.md','/.git/config'])need((await request(p)).status===404,'AUTH_SCOPE');
  need((await request(target('kline',{symbol:'XRPUSDT',interval:'15m',endTime:String(clock()),limit:'200',type:'LAST_PRICE'}))).status===403,'AUTH_SCOPE');
  // Forge a non-HTTPS forwarded value over real HTTPS, without any sensitive traffic.
  // Edge rewriting is only proved if the request succeeds despite the supplied value.
  const edge=await request('/api/beta/health',{headers:{'x-forwarded-proto':'http'}});
  proof.edgeRewritesForwardedProto=edge.status===200;
  const rows=new Map();let end=clock(),step=900000;
  // Reuse the tested official Bitunix adapter (including array/seconds support).
  // Only authenticated gateway transport is substituted. Log shape/count, never
  // full upstream data, credentials, or URLs.
  const adapter=makeBitunixFetchPage({fetchImpl:async url=>{
   const u=new URL(url);need(u.origin==='https://fapi.bitunix.com','MARKET_HTTP');
   proof.marketCalls++;
   const r=await request('/api/bitunix/proxy?url='+encodeURIComponent(u.href));
   need(r.ok,'MARKET_HTTP');
   const j=await r.clone().json(),d=j?.data?.list??j?.data;
   proof.lastPayload={code:typeof j.code==='number'||/^\d{1,8}$/.test(String(j.code))?String(j.code):'unknown',array:Array.isArray(d),count:Array.isArray(d)?d.length:0,firstType:Array.isArray(d)&&d.length?(Array.isArray(d[0])?'array':typeof d[0]):'empty'};
   return r;
  }});
  for(let i=0;i<3;i++){
   let p;try{p=await adapter({symbol:'BTCUSDT',interval:'15m',startTime:end-200*step,endTime:end,limit:200});}catch{throw Error('MARKET_PAYLOAD')}
   need(p.length>0,'MARKET_PAYLOAD');
   const bars=p.map(b=>({time:Number(b.time),open:Number(b.open),high:Number(b.high),low:Number(b.low),close:Number(b.close),volume:Number(b.volume??0)}));
   need(bars.every(b=>Number.isSafeInteger(b.time)&&b.time%step===0&&[b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite)),'MARKET_PAYLOAD');
   for(const bar of bars)rows.set(bar.time,bar);end=Math.min(...bars.map(b=>b.time));
  }
  const sorted=[...rows.values()].sort((a,b)=>a.time-b.time),cutoff=Math.floor(clock()/step)*step,closed=sorted.filter(b=>b.time<cutoff);
  need(sorted.length>=500&&closed.length>=500,'MARKET_LENGTH');
  // Include preceding real candle(s), so the selected 500 bars can retain evidence.
  const selected=closed.slice(-501),normalized=normalizeBitunixOpenEnvelope(selected,{intervalMs:step});
  need(!normalized.issues.length,'MARKET_ENVELOPE');
  const candles=normalized.candles.slice(-500).map(b=>({...b,time:b.time/1000}));
  need(candles.length===500&&candles.every((b,i)=>!i||b.time-candles[i-1].time===900),'MARKET_CONTIGUITY');
  const cipher=calculateCjCipherWaveTrend(candles);
  need(cipher.length===500&&cipher.filter(b=>b.dotColor).every(b=>b.time<cutoff/1000),'CIPHER_CALC');
  proof.closed=500;proof.corrections=normalized.changes.length;proof.cipherRows=cipher.length;proof.dots=cipher.filter(b=>b.dotColor).length;
  proof.marketCalls++;
  const ticker=await request(target('tickers'));need(ticker.ok,'MARKET_HTTP');const j=await ticker.json(),data=j.data?.list??j.data;
  need(Array.isArray(data)&&['BTCUSDT','ETHUSDT','SOLUSDT'].every(s=>data.some(x=>x.symbol===s)),'MARKET_PAYLOAD');
  proof.tickerCount=data.length;proof.status='PASS';
 }catch(e){proof.code=allowed.has(e.message)?e.message:'REQUEST_OR_PARSE_FAILED';}
 finally{accounts.delete(id);}
 try{proof.revoked=(await request('/')).status===401;if(!proof.revoked){proof.status='FAIL';proof.code='REVOKE';}}catch{proof.status='FAIL';proof.code='REVOKE';}
 return proof;
}
