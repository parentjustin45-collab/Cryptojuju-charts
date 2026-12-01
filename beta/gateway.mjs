// Private beta candidate: no database, trading, research runtime or production deployment.
import {createServer} from 'node:http';
import {createServer as createTlsServer} from 'node:https';
import {createHash,timingSafeEqual,randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {dirname,resolve} from 'node:path';
import {validateReview} from './call-review-contract.mjs';
const REVIEW_TARGET='https://cryptojuju-api.onrender.com/internal/beta/call-review';

const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const SYMBOLS=['BTCUSDT','ETHUSDT','SOLUSDT'],FRAMES=['15m','30m','1h','4h','1d'];
const digest=s=>createHash('sha256').update(s).digest();
const FAIL=digest('invalid-beta-token');
const ID=/^[a-z0-9][a-z0-9_-]{0,31}$/;
export function parseAccounts(raw){
 const o=JSON.parse(raw||'null');
 if(!o||Array.isArray(o)||typeof o!=='object'||Object.keys(o).length<1||Object.keys(o).length>20)throw Error('BETA_ACCOUNTS_REQUIRED');
 const result=new Map();
 for(const [id,hash] of Object.entries(o)){
  if(!ID.test(id)||typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash))throw Error('BETA_ACCOUNT_INVALID');
  result.set(id,Buffer.from(hash,'hex'));
 }
 return result;
}
export function renderSettings(env){
 const host=env.CJ_BETA_PUBLIC_HOST;
 if(env.CJ_BETA_EDGE_MODE!=='render'||!/^([a-z0-9][a-z0-9-]{0,62})\.onrender\.com$/.test(host||'')||host==='cryptojuju-api.onrender.com')throw Error('BETA_DISTINCT_RENDER_HOST_REQUIRED');
 return {publicHost:host,edgeMode:'render',port:Number(env.PORT||10000)};
}
export function newInvite(){const token=randomBytes(32).toString('base64url');return {token,sha256:digest(token).toString('hex')};}
function authenticate(header,accounts){
 if(typeof header!=='string'||header.length>256||!header.startsWith('Basic '))return null;
 const value=Buffer.from(header.slice(6),'base64').toString('utf8'),i=value.indexOf(':');
 const id=value.slice(0,i),token=value.slice(i+1),known=accounts.get(id);
 const valid=timingSafeEqual(digest(token),known??FAIL);
 return i>0&&ID.test(id)&&/^[A-Za-z0-9_-]{43}$/.test(token)&&known&&valid?id:null;
}
export function marketTarget(raw){
 if(typeof raw!=='string'||raw.length>1024)return null;
 let u;try{u=new URL(raw)}catch{return null}
 if(u.origin!=='https://fapi.bitunix.com'||u.username||u.password||u.hash)return null;
 const kline='/api/v1/futures/market/kline',ticker='/api/v1/futures/market/tickers';
 if(u.pathname!==kline&&u.pathname!==ticker)return null;
 const keys=[...u.searchParams.keys()];
 if(new Set(keys).size!==keys.length)return null;
 if(u.pathname===ticker){if(keys.length)return null;return u;}
 if(keys.some(k=>!['symbol','interval','endTime','limit','type'].includes(k))||
  !SYMBOLS.includes(u.searchParams.get('symbol'))||!FRAMES.includes(u.searchParams.get('interval'))||
  !/^\d{13}$/.test(u.searchParams.get('endTime')||'')||!/^[1-9]\d{0,2}$/.test(u.searchParams.get('limit')||'')||
  +u.searchParams.get('limit')>200||u.searchParams.get('type')!=='LAST_PRICE')return null;
 return u;
}
function replaceOnce(s,a,b){if(!s.includes(a)||s.indexOf(a)!==s.lastIndexOf(a))throw Error('BETA_HTML_CONTRACT_CHANGED: '+a.slice(0,50));return s.replace(a,b);}
export function prepareBetaHtml(original){
 let s=original;const rep=(a,b)=>s=replaceOnce(s,a,b);
 rep('https://unpkg.com/lightweight-charts@4.2.2/dist/lightweight-charts.standalone.production.js','/assets/lightweight-charts.js');
 rep('const CRYPTOJUJU_API="https://cryptojuju-api.onrender.com";','const CRYPTOJUJU_API=location.origin;');
 rep('fetch(cjAssertSafeRestUrl(CRYPTOJUJU_API+"/")','fetch(cjAssertSafeRestUrl(CRYPTOJUJU_API+"/api/beta/health")');
 rep('apiGood==="https://cryptojuju-api.onrender.com/"','apiGood===location.origin+"/"');
 rep('const good=cjAssertSafeRestUrl("https://fapi.bitunix.com/api/v1/futures/market/kline")','const good=cjAssertSafeRestUrl(location.origin+"/api/bitunix/proxy")');
 rep('good.startsWith("https://fapi.bitunix.com/")','good===location.origin+"/api/bitunix/proxy"');
 // Restrict all REST to this authenticated origin. No other-exchange fallback.
 rep('if(u.protocol!=="https:"||!CJ_ALLOWED_HTTPS_ORIGINS.has(u.origin))throw Error("CJ SECURITY: REST origin blocked");','if(u.origin!==location.origin||!(u.protocol==="https:"||["127.0.0.1","localhost"].includes(u.hostname)))throw Error("CJ BETA: REST origin blocked");');
 s=s.replaceAll('credentials:"omit"','credentials:"same-origin"').replaceAll('redirect:"follow"','redirect:"error"');
 const a=s.indexOf('const WATCHLIST='),b=s.indexOf('];',a);
 if(a<0||b<0)throw Error('BETA_WATCHLIST_CONTRACT');
 s=s.slice(0,a)+'const WATCHLIST='+JSON.stringify(SYMBOLS.map(symbol=>({tv:symbol,symbol,label:symbol})))+';'+s.slice(b+2);
 rep('const frames={"1m":"1m","5m":"5m","15m":"15m","30m":"30m","1H":"1h","2H":"2h","4H":"4h","6H":"6h","12H":"12h","1D":"1d","1W":"1w"};','const frames={"15m":"15m","30m":"30m","1H":"1h","4H":"4h","1D":"1d"};');
 // Adapt the built-in diagnostic, not the market scope or calculation engines.
 rep("t(\"Watchlist\",Array.isArray(WATCHLIST)&&WATCHLIST.length===667,`count=${WATCHLIST.length}`);","t(\"Watchlist\",Array.isArray(WATCHLIST)&&WATCHLIST.length===3&&new Set(WATCHLIST.map(x=>x.symbol)).size===3&&[\"BTCUSDT\",\"ETHUSDT\",\"SOLUSDT\"].every(s=>WATCHLIST.some(x=>x.symbol===s)),`count=${WATCHLIST.length}/3 • ${WATCHLIST.map(x=>x.symbol).join(\" • \")}`);");
 rep("t(\"Frames\",frames[\"15m\"]===\"15m\"&&frames[\"1H\"]===\"1h\"&&frames[\"4H\"]===\"4h\"&&frames[\"1D\"]===\"1d\"&&frames[\"1W\"]===\"1w\",`15m=${frames[\"15m\"]} • 1H=${frames[\"1H\"]} • 4H=${frames[\"4H\"]} • 1D=${frames[\"1D\"]} • 1W=${frames[\"1W\"]}`);","t(\"Frames\",Object.keys(frames).length===5&&frames[\"15m\"]===\"15m\"&&frames[\"30m\"]===\"30m\"&&frames[\"1H\"]===\"1h\"&&frames[\"4H\"]===\"4h\"&&frames[\"1D\"]===\"1d\",Object.entries(frames).map(([k,v])=>`${k}=${v}`).join(\" • \"));");
 rep('{s:"XRPUSDT",f:"4h"}','{s:"BTCUSDT",f:"4h"}');
 rep('let sv=JSON.parse(localStorage.getItem("cj16_"+i)||"null")||def[i],el=','let sv;try{sv=JSON.parse(localStorage.getItem("cj16_"+i)||"null")}catch{}if(!sv||!WATCHLIST.some(x=>x.symbol===sv.s)||!Object.values(frames).includes(sv.f))sv=def[i];let el=');
 s=s.replaceAll('667 symboles','3 marchés bêta');
 rep('data-x="watchstate"> WATCH · Retournement possible (expérimental)','data-x="watchstate" disabled> WATCH · Non disponible dans la bêta');
 rep('Désactivé par défaut • Observation seulement • Aucune flèche ni entrée/sortie de position.','Réservé à la recherche. Aucun signal expérimental dans la bêta.');
 rep('function refreshExperimentalWatch(o){','function refreshExperimentalWatch(o){if(true){const badge=o.el.querySelector(".cjWatchBadge");if(badge)badge.hidden=true;return;}');
 // Retry only short concurrency throttles. Do not fall through to other exchanges,
 // and do not retry quota exhaustion or authentication errors.
 const begin=s.indexOf('async function fetchJson(url,ms=10000)'),end=s.indexOf('async function tryHistory(s,f)',begin);
 if(begin<0||end<0)throw Error('BETA_FETCH_CONTRACT');
 s=s.slice(0,begin)+`async function fetchJson(url,ms=10000){
 url=cjAssertSafeRestUrl(url);
 for(let attempt=0;attempt<3;attempt++){
  const c=new AbortController(),tm=setTimeout(()=>c.abort(),ms);
  try{
   const r=await fetch(url,{cache:"no-store",mode:"cors",credentials:"same-origin",redirect:"error",referrerPolicy:"no-referrer",signal:c.signal});
   if(r.status===429){
    const retry=Number(r.headers.get("Retry-After"));
    if(retry>=1&&retry<=3&&attempt<2){await new Promise(resolve=>setTimeout(resolve,retry*1000+Math.random()*350));continue;}
    throw Object.assign(Error("Bêta occupée — réessayer plus tard"),{cjStop:true});
   }
   if(r.status===401||r.status===403)throw Object.assign(Error("Accès bêta refusé"),{cjStop:true});
   if(!r.ok)throw Error("HTTP "+r.status);
   return await r.json();
  }finally{clearTimeout(tm)}
 }
 throw Object.assign(Error("Bêta occupée"),{cjStop:true});
}
`+s.slice(end);
 // The private beta has one permitted historical source. Keep the established
 // three-page loader and remove the alternate routes from its executable path.
 const loadStart=s.indexOf(' // First choice: CryptoJuju server -> Bitunix.');
 const loadEnd=s.indexOf('/* V1.22.0 P1',loadStart);
 if(loadStart<0||loadEnd<0)throw Error('BETA_HISTORY_CONTRACT');
 s=s.slice(0,loadStart)+` const rows=await cryptoJujuServerHistory();
 return {rows:clean(rows),source:"Bitunix Futures"};
}
`+s.slice(loadEnd);
 const marketStart=s.indexOf("  const jobs=[",s.indexOf('async function fetchMarket24()'));
 const marketEnd=s.indexOf('  let merged=new Map();',marketStart);
 if(marketStart<0||marketEnd<0)throw Error('BETA_TICKER_CONTRACT');
 s=s.slice(0,marketStart)+`  const jobs=[['Bitunix',CRYPTOJUJU_API+'/api/bitunix/proxy?url='+encodeURIComponent('https://fapi.bitunix.com/api/v1/futures/market/tickers')]];
`+s.slice(marketEnd);
 const buildSha256=createHash('sha256').update(original).digest('hex');
 rep('</script></body></html>',"\nimport('/beta/call-review-ui.mjs').then(m=>m.initCallReview(cards,"+JSON.stringify(buildSha256)+")).catch(()=>console.error('Call review module unavailable'));\n</script></body></html>");
 const scripts=[...s.matchAll(/<script>([\s\S]*?)<\/script>/g)];
 if(scripts.length!==1)throw Error('BETA_SCRIPT_CONTRACT');
 const hash=createHash('sha256').update(scripts[0][1]).digest('base64');
 const csp="default-src 'none'; script-src 'self' 'sha256-"+hash+"'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' wss://fapi.bitunix.com/public/; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'";
 return {html:s,csp};
}
const assetPaths=new Map([
 ['/beta/call-review-contract.mjs','beta/call-review-contract.mjs'],
 ['/beta/call-review-ui.mjs','beta/call-review-ui.mjs'],
 ['/backtest/agents/cj-cipher-beta-input.mjs','backtest/agents/cj-cipher-beta-input.mjs'],
 ['/backtest/agents/cj-cipher-wavetrend-v1.mjs','backtest/agents/cj-cipher-wavetrend-v1.mjs'],
 ['/assets/lightweight-charts.js','beta/node_modules/lightweight-charts/dist/lightweight-charts.standalone.production.js']
]);
export async function createBetaServer({accounts,fetchImpl=globalThis.fetch,root=ROOT,clock=Date.now,globalLimit=1500,accountLimit=240,requireHttps=true,edgeMode='direct',publicHost=null,tls=null,allRequestLimit=600,reviewSecret='',reviewFetch=globalThis.fetch}={}){
 if(!(accounts instanceof Map)||!accounts.size)throw Error('BETA_ACCOUNTS_REQUIRED');
 if(!['direct','render'].includes(edgeMode)||edgeMode==='render'&&(!requireHttps||!publicHost||!/^([a-z0-9][a-z0-9-]{0,62})\.onrender\.com$/.test(publicHost)||publicHost==='cryptojuju-api.onrender.com'))throw Error('BETA_EDGE_CONFIG_INVALID');
 if(requireHttps&&edgeMode==='direct'&&!tls)throw Error('BETA_TLS_REQUIRED');
 const original=await readFile(resolve(root,'index.html'),'utf8');
 const {html,csp}=prepareBetaHtml(original),buildSha256=createHash('sha256').update(original).digest('hex');
 const reviewEnabled=/^[a-f0-9]{64}$/.test(reviewSecret),reviewBusy=new Set();
 const assets=new Map(await Promise.all([...assetPaths].map(async ([url,path])=>[url,await readFile(resolve(root,path))])));
 const quota=new Map(),allQuota=new Map(),busy=new Map();let totalBusy=0,global={start:0,n:0},failed={start:0,n:0};
 function tick(bucket,limit){const now=clock();if(now-bucket.start>=60000||now<bucket.start){bucket.start=now;bucket.n=0;}return ++bucket.n<=limit;}
 function take(id){let b=quota.get(id);if(!b){b={start:clock(),n:0};quota.set(id,b);}return tick(b,accountLimit)&&tick(global,globalLimit);}
 const handler=async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy',csp);
  const send=(status,body,type='application/json; charset=utf-8')=>{res.writeHead(status,{'Content-Type':type});res.end(body);};
  const error=(status,code)=>send(status,JSON.stringify({error:code}));
  try{
   // Health probe exposes only liveness, never source, accounts or research state.
   if(req.method==='GET'&&req.url==='/healthz')return send(200,'{"status":"online"}');
   if(publicHost&&req.headers.host!==publicHost)return error(400,'HOST_BLOCKED');
   const secure=req.socket.encrypted===true||(edgeMode==='render'&&req.headers['x-forwarded-proto']==='https');
   if(requireHttps&&!secure)return error(400,'HTTPS_REQUIRED');
   if(requireHttps)res.setHeader('Strict-Transport-Security','max-age=31536000');
   const id=authenticate(req.headers.authorization,accounts);
   if(!id){if(!tick(failed,120))return error(429,'AUTH_RATE_LIMIT');res.setHeader('WWW-Authenticate','Basic realm="CryptoJuju private beta", charset="UTF-8"');return error(401,'AUTH_REQUIRED');}
   if(req.method!=='GET'&&!(req.method==='POST'&&req.url==='/api/beta/call-review'))return error(405,'METHOD_NOT_ALLOWED');
   let all=allQuota.get(id);if(!all){all={start:clock(),n:0};allQuota.set(id,all);}
   if(!tick(all,allRequestLimit)){res.setHeader('Retry-After','60');return error(429,'ACCOUNT_RATE_LIMIT');}
   if(req.headers.origin&&req.headers.origin!==(requireHttps?'https://':'http://')+req.headers.host)return error(403,'ORIGIN_BLOCKED');
   const u=new URL(req.url,'http://beta.invalid');
   if(u.origin!=='http://beta.invalid')return error(400,'INVALID_PATH');
   if(req.method==='POST'){
    if(!reviewEnabled)return error(503,'REVIEW_STORE_NOT_READY');
    const origin=(requireHttps?'https://':'http://')+req.headers.host;
    if(req.headers.origin!==origin||(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'))return error(403,'REVIEW_ORIGIN_BLOCKED');
    if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']||''))return error(415,'REVIEW_JSON_REQUIRED');
    const length=Number(req.headers['content-length']);if(!Number.isSafeInteger(length)||length<1||length>8192||req.headers['transfer-encoding'])return error(413,'REVIEW_BODY_LIMIT');
    if(reviewBusy.has(id)||reviewBusy.size>=2)return error(429,'REVIEW_BUSY');
    reviewBusy.add(id);
    const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),8000);
    try{
     const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>8192)return error(413,'REVIEW_BODY_LIMIT');chunks.push(chunk);}
     let record;try{record=validateReview(JSON.parse(Buffer.concat(chunks).toString('utf8')),clock());if(record.buildSha256!==buildSha256)throw Error('BUILD');}catch{return error(400,'REVIEW_INVALID');}
     const hash=createHash('sha256').update(JSON.stringify(record)).digest('hex');
     const upstream=await reviewFetch(REVIEW_TARGET,{method:'POST',redirect:'error',headers:{authorization:'Bearer '+reviewSecret,'content-type':'application/json',accept:'application/json'},body:JSON.stringify({actor:id,record}),signal:ctrl.signal});
     if(![200,201].includes(upstream.status))return error([400,409,429,503].includes(upstream.status)?upstream.status:503,'REVIEW_NOT_CONFIRMED');
     const r=await upstream.json();
     if(r.stored!==true||r.id!==record.id||r.payloadSha256!==hash||!['PENDING_REVIEW','VERIFIED','REJECTED'].includes(r.status)||typeof r.duplicate!=='boolean'||!Number.isFinite(Date.parse(r.receivedAt)))return error(502,'REVIEW_RECEIPT_INVALID');
     return send(upstream.status,JSON.stringify({stored:true,id:r.id,payloadSha256:r.payloadSha256,status:r.status,receivedAt:r.receivedAt,duplicate:r.duplicate}));
    }catch{return error(503,'REVIEW_NOT_CONFIRMED');}finally{clearTimeout(timer);reviewBusy.delete(id);}
   }
   if(u.pathname==='/'||u.pathname==='/index.html')return send(200,html,'text/html; charset=utf-8');
   if(assets.has(u.pathname))return send(200,assets.get(u.pathname),'text/javascript; charset=utf-8');
   if(u.pathname==='/api/beta/health')return send(200,JSON.stringify({status:'online',version:'1.26.0-beta-candidate',bitunixProxy:'online'}));
   if(u.pathname!=='/api/bitunix/proxy')return error(404,'NOT_FOUND');
   if(req.headers['sec-fetch-site']==='cross-site'||req.headers['sec-fetch-site']==='same-site')return error(403,'CROSS_ORIGIN_BLOCKED');
   const target=u.searchParams.getAll('url').length===1&&[...u.searchParams.keys()].length===1?marketTarget(u.searchParams.get('url')):null;
   if(!target)return error(403,'MARKET_SCOPE_BLOCKED');
   if((busy.get(id)||0)>=8||totalBusy>=24){res.setHeader('Retry-After','2');return error(429,'MARKET_BUSY');}
   if(!take(id)){res.setHeader('Retry-After','60');return error(429,'MARKET_RATE_LIMIT');}
   busy.set(id,(busy.get(id)||0)+1);totalBusy++;
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000),closed=()=>{if(!res.writableEnded)controller.abort()};res.once('close',closed);
   try{
    const upstream=await fetchImpl(target.href,{method:'GET',redirect:'error',headers:{accept:'application/json','user-agent':'CryptoJuju-Beta/1.0'},signal:controller.signal});
    if(!upstream.ok||!String(upstream.headers.get('content-type')).includes('application/json'))return error(502,'UPSTREAM_REJECTED');
    const max=2*1024*1024;if(Number(upstream.headers.get('content-length'))>max)return error(502,'UPSTREAM_TOO_LARGE');
    const reader=upstream.body.getReader(),chunks=[];let size=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();return error(502,'UPSTREAM_TOO_LARGE');}chunks.push(Buffer.from(value));}}finally{reader.releaseLock();}
    const body=Buffer.concat(chunks);JSON.parse(body.toString('utf8'));return send(200,body);
   }catch{return error(502,'MARKET_UNAVAILABLE');}
   finally{clearTimeout(timer);res.off('close',closed);totalBusy--;busy.set(id,busy.get(id)-1);}
  }catch{if(!res.headersSent)return error(400,'INVALID_REQUEST');res.end();}
 };
 const server=tls?createTlsServer(tls,handler):createServer(handler);
 server.maxConnections=128;server.keepAliveTimeout=5000;server.requestTimeout=20000;server.headersTimeout=10000;server.maxHeadersCount=40;
 return server;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv[2]==='invite'){console.log(JSON.stringify(newInvite()));}
 else {
  // Behind a trusted TLS-terminating edge only. Do not expose the origin directly.
  const accounts=parseAccounts(process.env.CJ_BETA_ACCOUNTS_JSON);
  const settings=renderSettings(process.env);
  const server=await createBetaServer({accounts,edgeMode:settings.edgeMode,publicHost:settings.publicHost,reviewSecret:process.env.CJ_CALL_REVIEW_SERVICE_SECRET});
  server.listen(settings.port,'0.0.0.0',()=>{
   console.log('Private beta gateway ready');
   const until=Date.parse(process.env.CJ_BETA_ACCEPTANCE_UNTIL||'');
   if(Number.isFinite(until)&&until>Date.now()&&until-Date.now()<=600000)
    void import('./hosted-operator-acceptance.mjs').then(m=>m.hostedOperatorAcceptance({accounts,host:settings.publicHost,until})).then(p=>console.log('CJ_BETA_OPERATOR_ACCEPTANCE '+JSON.stringify(p))).catch(()=>console.log('CJ_BETA_OPERATOR_ACCEPTANCE {"status":"FAIL","code":"STARTUP_AUDIT"}'));
  });
 }
}
