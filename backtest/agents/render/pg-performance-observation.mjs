/* Bounded passive instrumentation. Never logs SQL, params, result rows or errors.
 * Wall time includes client/queue/IO; it is not PostgreSQL CPU time. */
import {AsyncLocalStorage} from 'node:async_hooks';
import {performance} from 'node:perf_hooks';
import {randomUUID} from 'node:crypto';
const ctx=new AsyncLocalStorage(),instance=randomUUID();
const operations=new Set(['SELECT','INSERT','UPDATE','DELETE','CREATE','SET','BEGIN','COMMIT','ROLLBACK','WITH']);
function category(q){
 const s=typeof q==='string'?q:typeof q?.text==='string'?q.text:'';
 const op=s.trim().match(/^([A-Za-z]+)/)?.[1]?.toUpperCase();
 const table=s.match(/\b(?:FROM|INTO|UPDATE|TABLE(?: IF NOT EXISTS)?)\s+(cj_[a-z0-9_]{1,75})\b/i)?.[1]?.toLowerCase();
 return (operations.has(op)?op:'OTHER')+':'+(table??'other');
}
const safe=(v)=>typeof v==='string'&&/^[A-Z0-9_]{1,48}$/i.test(v)?v:null;
function record(c,q,ms,failed){
 if(!c)return;
 const k=category(q), bucket=c.groups.has(k)||c.groups.size<31?k:'OTHER:overflow';
 const g=c.groups.get(bucket)??{count:0,totalMs:0,maxMs:0,slow:0,failed:0};
 g.count++;g.totalMs+=ms;g.maxMs=Math.max(g.maxMs,ms);g.slow+=Number(ms>=250);g.failed+=Number(failed);c.groups.set(bucket,g);
 c.count++;c.totalMs+=ms;c.maxMs=Math.max(c.maxMs,ms);c.failed+=Number(failed);
}
const wrapped=new WeakMap();
function wrap(target,isPool){
 if(wrapped.has(target))return wrapped.get(target);
 const proxy=new Proxy(target,{get(t,k){
  if(k==='query')return (...args)=>{
   const c=ctx.getStore();if(!c||args.some(x=>typeof x==='function'))return t.query(...args);
   const start=performance.now();
   try{const r=t.query(...args);if(!r||typeof r.then!=='function')return r;
    return r.then(v=>{record(c,args[0],performance.now()-start,false);return v},e=>{record(c,args[0],performance.now()-start,true);throw e});
   }catch(e){record(c,args[0],performance.now()-start,true);throw e;}
  };
  if(k==='connect'&&isPool)return (...args)=>args.length?t.connect(...args):t.connect().then(c=>wrap(c,false));
  const v=Reflect.get(t,k,t);return typeof v==='function'?v.bind(t):v;
 }});
 wrapped.set(target,proxy);return proxy;
}
export function observePool(pool){return wrap(pool,true)}
const round=n=>Math.round(n*10)/10;
export async function observePhase(phase,run,{symbol,timeframe,bars}={}){
 if(process.env.CJ_PG_PERF_OBSERVE_ENABLED==='0')return run();
 const parent=ctx.getStore(),c={id:randomUUID(),groups:new Map(),count:0,totalMs:0,maxMs:0,failed:0};
 const meta={instance,phase:safe(phase)??'OTHER',id:c.id,parentId:parent?.id??null,symbol:safe(symbol),timeframe:safe(timeframe),bars:Number.isSafeInteger(bars)&&bars>0?bars:null};
 const start=performance.now();let outcome='ERROR';
 console.log('CJ_PG_PHASE_START '+JSON.stringify({...meta,at:new Date().toISOString()}));
 try{return await ctx.run(c,async()=>{const v=await run();outcome=safe(v?.status)??'RETURNED';return v})}
 finally{
  const groups=[...c.groups].sort((a,b)=>b[1].totalMs-a[1].totalMs).slice(0,12).map(([operation,g])=>({operation,...g,totalMs:round(g.totalMs),maxMs:round(g.maxMs)}));
  console.log('CJ_PG_PHASE_END '+JSON.stringify({...meta,at:new Date().toISOString(),outcome,wallMs:round(performance.now()-start),queryCount:c.count,queryWallMs:round(c.totalMs),maxQueryMs:round(c.maxMs),failedQueries:c.failed,groups,noSqlText:true,noValues:true}));
 }
}
