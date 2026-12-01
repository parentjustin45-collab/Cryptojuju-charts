import test from 'node:test';
import assert from 'node:assert/strict';
import {createBetaServer,parseAccounts,newInvite,marketTarget} from './gateway.mjs';
import {once} from 'node:events';
const a=newInvite(),b=newInvite(),accounts=parseAccounts(JSON.stringify({alpha:a.sha256,bravo:b.sha256}));
const auth=(id,token)=>'Basic '+Buffer.from(id+':'+token).toString('base64');
const endpoint='https://fapi.bitunix.com/api/v1/futures/market/kline?symbol=BTCUSDT&interval=1h&endTime=1796094000000&limit=200&type=LAST_PRICE';
const proxy=url=>'/api/bitunix/proxy?url='+encodeURIComponent(url);
test('fail closed credentials and exact market scope',()=>{
 assert.throws(()=>parseAccounts('{}'));assert.throws(()=>parseAccounts('{"x":"plain"}'));
 assert.ok(marketTarget(endpoint));assert.ok(marketTarget('https://fapi.bitunix.com/api/v1/futures/market/tickers'));
 for(const u of [endpoint.replace('BTCUSDT','XRPUSDT'),endpoint.replace('1h','5m'),endpoint+'&limit=1',endpoint.replace('200&','201&'),endpoint.replace('fapi.bitunix.com','example.com'),endpoint.replace('market/kline','trade/order'),endpoint.replace('https:','http:'),endpoint+'#x',endpoint.replace('https://','https://user@')])assert.equal(marketTarget(u),null,u);
});
test('server blocks unauthenticated files and research routes, enforces HTTPS, scope, quotas, no credential forwarding',async()=>{
 let calls=0,now=1796094000000;
 const server=await createBetaServer({accounts,clock:()=>now,accountLimit:2,fetchImpl:async(url,opts)=>{
  calls++;assert.equal(opts.redirect,'error');assert.equal(opts.method,'GET');assert.equal(opts.headers.authorization,undefined);assert.ok(marketTarget(url));return new Response('{"code":0,"data":[]}',{headers:{'content-type':'application/json'}});
 }});
 server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port;
 const get=(path,header,extra={},method='GET')=>fetch(base+path,{method,headers:{'x-forwarded-proto':'https',...(header?{authorization:header}:{}),...extra},redirect:'manual'});
 const aa=auth('alpha',a.token),bb=auth('bravo',b.token);
 try{
  assert.equal((await get('/',aa,{'x-forwarded-proto':'http'})).status,400);
  for(const path of ['/','/assets/lightweight-charts.js','/backtest/agents/cj-cipher-wavetrend-v1.mjs',proxy(endpoint)])assert.equal((await get(path)).status,401);
  assert.equal((await get('/',auth('alpha',b.token))).status,401);
  const page=await get('/',aa);assert.equal(page.status,200);assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.match(page.headers.get('cache-control'),/no-store/);const html=await page.text();assert.ok(!html.includes(a.token)&&!html.includes(a.sha256)&&html.includes('const CRYPTOJUJU_API=location.origin;'));
  assert.equal((await get('/assets/lightweight-charts.js',aa)).status,200);
  assert.equal((await get('/backtest/agents/cj-cipher-beta-input.mjs',aa)).status,200);
  for(const path of ['/api/agents/status','/backtest/agents/render/supervisor.mjs','/.git/config','/CRYPTOJUJU_MASTER_PROGRESS.md','/beta/gateway.mjs'])assert.equal((await get(path,aa)).status,404);
  assert.equal((await get(proxy(endpoint),aa,{'sec-fetch-site':'cross-site'})).status,403);
  assert.equal((await get(proxy(endpoint.replace('BTCUSDT','XRPUSDT')),aa)).status,403);
  assert.equal((await get(proxy(endpoint),aa,{},'POST')).status,405);
  assert.equal(calls,0);
  assert.equal((await get(proxy(endpoint),aa)).status,200);assert.equal((await get(proxy(endpoint),aa)).status,200);assert.equal((await get(proxy(endpoint),aa)).status,429);
  assert.equal((await get(proxy(endpoint),bb)).status,200);now+=60001;assert.equal((await get(proxy(endpoint),aa)).status,200);assert.equal(calls,4);
 }finally{await new Promise(r=>server.close(r));}
});
test('ten concurrent tester identities, bounded upstream, no production requests',async()=>{
 const invitations=Array.from({length:10},(_,i)=>({id:'test'+i,...newInvite()}));
 const map=parseAccounts(JSON.stringify(Object.fromEntries(invitations.map(x=>[x.id,x.sha256]))));
 let concurrent=0,peak=0;
 const server=await createBetaServer({accounts:map,requireHttps:false,fetchImpl:async()=>{concurrent++;peak=Math.max(peak,concurrent);await new Promise(r=>setTimeout(r,40));concurrent--;return new Response('{"code":0,"data":[]}',{headers:{'content-type':'application/json'}});}});
 server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port;
 try{
  const replies=await Promise.all(invitations.flatMap(x=>Array.from({length:3},()=>fetch(base+proxy(endpoint),{headers:{authorization:auth(x.id,x.token)}}))));
  const statuses=replies.map(r=>r.status);assert.ok(statuses.every(s=>s===200||s===429));assert.ok(statuses.includes(200));assert.ok(peak<=24);console.log('CJ_BETA_CONCURRENCY_FIXTURE '+JSON.stringify({testers:10,requests:30,ok:statuses.filter(s=>s===200).length,limited:statuses.filter(s=>s===429).length,peak}));
 }finally{await new Promise(r=>server.close(r));}
});
