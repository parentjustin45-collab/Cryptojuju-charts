import test from 'node:test';
import assert from 'node:assert/strict';
import {hostedOperatorAcceptance} from './hosted-operator-acceptance.mjs';
import {createHash} from 'node:crypto';
test('ephemeral hosted acceptance uses exact origin, bounded real-shape fixtures and removes credentials',async()=>{
 const clock=()=>1796100000000,until=clock()+120000,accounts=new Map();let calls=0,htmlAttempts=0;
 const fetchImpl=async(url,opts)=>{
  const u=new URL(url);assert.equal(u.origin,'https://fixture-beta.onrender.com');assert.equal(opts.redirect,'error');
  if(u.pathname==='/healthz')return Response.json({status:'online'});
  const [id,token]=Buffer.from(opts.headers.authorization.slice(6),'base64').toString().split(':');
  if(!accounts.has(id))return Response.json({error:'AUTH_REQUIRED'},{status:401});
  assert.ok(accounts.get(id).equals(createHash('sha256').update(token).digest()));
  if(u.pathname==='/'&&++htmlAttempts===1)return Response.json({error:'AUTH_REQUIRED'},{status:401});
  if(u.pathname==='/')return new Response('const CRYPTOJUJU_API=location.origin;',{headers:{'content-security-policy':"frame-ancestors 'none'"}});
  if(u.pathname.endsWith('.js')||u.pathname.endsWith('.mjs'))return new Response('module',{headers:{'content-type':'text/javascript'}});
  if(u.pathname==='/api/beta/health')return Response.json({status:'online'});
  if(u.pathname!=='/api/bitunix/proxy')return new Response(null,{status:404});
  const target=new URL(u.searchParams.get('url'));if(target.searchParams.get('symbol')==='XRPUSDT')return new Response(null,{status:403});
  calls++;if(target.pathname.endsWith('/tickers'))return Response.json({data:['BTCUSDT','ETHUSDT','SOLUSDT'].map(symbol=>({symbol}))});
  const step=900000,end=Math.floor(Number(target.searchParams.get('endTime'))/step)*step;
  return Response.json({data:Array.from({length:200},(_,i)=>{const time=end-i*step,v=100+Math.sin(time/step/7)*5;return i%2?[time/1000,v,v+1,v-1,v,100]:{time,open:v,high:v+1,low:v-1,close:v,baseVol:100};})});
 };
 const p=await hostedOperatorAcceptance({accounts,host:'fixture-beta.onrender.com',until,clock,fetchImpl,sleep:async()=>{}});assert.equal(p.status,'PASS',JSON.stringify(p));assert.equal(p.closed,500);assert.equal(p.revoked,true);assert.equal(calls,4);assert.equal(htmlAttempts,2);assert.equal(accounts.size,0);
 assert.deepEqual(await hostedOperatorAcceptance({accounts,host:'fixture-beta.onrender.com',until:clock(),clock,fetchImpl}),{status:'INACTIVE'});
});
