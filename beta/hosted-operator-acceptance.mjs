// Bounded opt-in acceptance, no public audit route or persisted credential.
import {randomBytes,createHash} from 'node:crypto';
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
  for(let i=0;i<3;i++){
   proof.marketCalls++;
   const r=await request(target('kline',{symbol:'BTCUSDT',interval:'15m',endTime:String(end),limit:'200',type:'LAST_PRICE'}));
   need(r.ok,'MARKET_HTTP');const j=await r.json(),data=j.data?.list??j.data;
   need(Array.isArray(data)&&data.length>0,'MARKET_PAYLOAD');
   const p=data.map(b=>({time:Number(b.time??b.ts??b.t??b.openTime),open:Number(b.open??b.o),high:Number(b.high??b.h),low:Number(b.low??b.l),close:Number(b.close??b.c),volume:Number(b.baseVol??b.volume??b.v??0)}));
   need(p.every(b=>Number.isSafeInteger(b.time)&&b.time%step===0&&[b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite)),'MARKET_PAYLOAD');
   for(const b of p)rows.set(b.time,b);end=Math.min(...p.map(b=>b.time))-1;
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
