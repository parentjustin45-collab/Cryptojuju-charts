/* Beta audit: actual unmodified frontend in Chromium. All external HTTP and WS
 * intercepted with explicit synthetic fixtures. No production API/DB/trading.
 * Report individual failures; never interpret fixture success as live acceptance. */
import {chromium} from 'playwright';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const html=await readFile('index.html','utf8'),hash=createHash('sha256').update(html).digest('hex');
const chart=await readFile('node_modules/lightweight-charts/dist/lightweight-charts.standalone.production.js');
const cipherFiles=new Map(await Promise.all(['cj-cipher-beta-input.mjs','cj-cipher-wavetrend-v1.mjs'].map(async n=>['/backtest/agents/'+n,await readFile('backtest/agents/'+n,'utf8')])));
const base='http://beta-audit.local',report={protocol:'CJ_BETA_UI_AUDIT_V1',indexSha256:hash,fixtureOnly:true,liveAcceptance:false,checks:[],pageErrors:[],externalRequestsIntercepted:0};
const steps={'1m':60,'5m':300,'15m':900,'30m':1800,'1h':3600,'2h':7200,'4h':14400,'6h':21600,'12h':43200,'1d':86400,'1w':604800};
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
async function check(name,fn){try{const details=await fn();report.checks.push({name,status:'PASS',details});}catch(e){report.checks.push({name,status:'FAIL',error:String(e.message).slice(0,500)});}}
async function context(viewport,mobile=false,htmlOverride=html,baseline=false){
 const ctx=await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile,locale:'fr-CA',timezoneId:'America/Toronto',serviceWorkers:'block'});
 const sockets=[];let klineRequests=0;
 await ctx.routeWebSocket('**/*',ws=>{const rec={ws,symbol:null,channel:null,closed:false};sockets.push(rec);ws.onMessage(raw=>{try{const m=JSON.parse(raw);if(m.op==='subscribe'){rec.symbol=m.args[0].symbol;rec.channel=m.args[0].ch;}}catch{}});ws.onClose(()=>{rec.closed=true;});});
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.origin===base&&cipherFiles.has(u.pathname))return r.fulfill({body:cipherFiles.get(u.pathname),contentType:'text/javascript'});
  if(u.origin===base&&u.pathname==='/index.html')return r.fulfill({body:htmlOverride,contentType:'text/html'});
  if(u.pathname.endsWith('lightweight-charts.standalone.production.js'))return r.fulfill({body:chart,contentType:'text/javascript'});
  report.externalRequestsIntercepted++;
  let x=u;
  try{if(u.searchParams.has('url'))x=new URL(u.searchParams.get('url'));else if(u.hostname==='corsproxy.io')x=new URL(decodeURIComponent(u.search.slice(1)));}catch{}
  const headers={'access-control-allow-origin':'*','content-type':'application/json'};
  if(x.pathname.includes('kline')&&x.hostname==='fapi.bitunix.com'){
   klineRequests++;
   const tf=x.searchParams.get('interval')||'15m',step=steps[tf]||900,end=Number(x.searchParams.get('endTime'))||Date.now(),last=Math.floor(end/1000/step)*step;
   const data=Array.from({length:200},(_,i)=>{const t=last-(199-i)*step,v=(x.searchParams.get('symbol')==='ETHUSDT'?200:x.searchParams.get('symbol')==='SOLUSDT'?300:100)+Math.sin(t/step/7)*4;return {time:t*1000,open:v,high:v+2,low:v-2,close:v+.1,volume:1000};});
   return r.fulfill({status:200,headers,body:JSON.stringify({code:0,data})});
  }
  if(x.pathname.includes('tickers')||x.pathname.includes('ticker/24hr'))return r.fulfill({status:200,headers,body:JSON.stringify({data:x.hostname==='fapi.bitunix.com'?[{symbol:'BTCUSDT',lastPrice:105,open:100},{symbol:'ETHUSDT',lastPrice:103,open:100}]:x.hostname==='api.bitget.com'?[{symbol:'SOLUSDT',lastPrice:102,open:100,change24h:0.02}]:[]})});
  return r.fulfill({status:200,headers,body:JSON.stringify({ok:true,data:[]})});
 });
 const page=await ctx.newPage();page.on('pageerror',e=>report.pageErrors.push({mobile,message:String(e).slice(0,400),stack:String(e.stack||'').slice(0,1500)}));
 await page.goto(base+'/index.html',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(baseline=>typeof cards!=='undefined'&&cards.length===4&&(baseline?cards.every(c=>c.data.length>0):cards[0].data.length>0&&cards.slice(1).every(c=>c.cjSuspended&&c.data.length===0)),baseline,{timeout:40000});
 await page.waitForFunction(n=>cards.filter(c=>c.ws?.readyState===1).length===n,baseline?4:1);
 return {ctx,page,sockets,klineRequests:()=>klineRequests};
}
async function resourceSnapshot(c){const state=await c.page.evaluate(()=>({sockets:cards.filter(o=>o.ws?.readyState===1).length,countdown:cards.filter(o=>!!o.countdownTimer).length,health:cards.filter(o=>!!o.healthTimer).length,bars:cards.reduce((n,o)=>n+o.data.length,0),series:cards.reduce((n,o)=>n+o.cs.data().length,0),hiddenBars:cards.slice(1).reduce((n,o)=>n+o.data.length,0)}));return {...state,klineRequests:c.klineRequests()};}
try{
 const old=execFileSync('git',['show','804a71bfda13e75706f3e2a47fbca16babb325ff:index.html'],{encoding:'utf8',maxBuffer:10*1024*1024});
 report.panelBaseline={};
 for(const mobile of [false,true]){
  const label=mobile?'mobile':'desktop',viewport=mobile?{width:390,height:844}:{width:1440,height:900};let c;
  const baseline=await context(viewport,mobile,old,true);report.panelBaseline[label]=await resourceSnapshot(baseline);await baseline.ctx.close();
  try{c=await context(mobile?{width:390,height:844}:{width:1440,height:900},mobile);}catch(e){report.checks.push({name:label+' startup',status:'FAIL',error:String(e.message).slice(0,500)});continue;}
  const {ctx,page,sockets}=c,card=page.locator('#grid .card').first();
  await check(label+' startup / actual candle series',async()=>page.evaluate(()=>({panels:cards.length,counts:cards.map(c=>c.data.length),series:cards.map(c=>c.cs.data().length),quality:cards.map(c=>c.cjHistoryQuality?.status)})));
  await check(label+' lazy panel startup resource reduction',async()=>{const old=report.panelBaseline[label],now=await resourceSnapshot(c);assert.equal(old.sockets,4);assert.equal(now.sockets,1);assert.equal(now.bars,500);assert.equal(now.hiddenBars,0);assert.equal(now.countdown,1);assert.ok(now.klineRequests<old.klineRequests);return {before:old,after:now};});
  for(const [layout,n] of [['two',2],['four',4],['one',1]])await check(label+' layout '+layout,async()=>{
   await page.locator('.layout button[data-l="'+layout+'"]').click();
   await page.waitForFunction(n=>cards.filter(c=>getComputedStyle(c.el).display!=='none').length===n&&cards.filter(c=>!c.cjSuspended&&c.data.length===500&&c.ws?.readyState===1).length===n&&cards.filter(c=>c.cjSuspended).every(c=>!c.ws&&!c.pinger&&!c.healthTimer&&!c.countdownTimer&&!c.data.length),n);
   return resourceSnapshot(c);
  });
  await check(label+' hidden panel resume and rapid layout changes',async()=>{
   await page.locator('.layout button[data-l="two"]').click();
   await page.waitForFunction(()=>cards[1].data.length===500&&cards[1].ws?.readyState===1);
   const initial=c.klineRequests();
   const before=await page.evaluate(()=>{const o=cards[1];o.el.querySelector('[data-x="cipher"]').checked=true;saveIndicatorState(o);renderIndicators(o);return {symbol:o.el.querySelector('.sym').value,tf:o.interval,last:o.data.at(-1).time};});
   await page.locator('.layout button[data-l="one"]').click();
   await page.waitForFunction(()=>cards[1].cjSuspended&&!cards[1].data.length&&!cards[1].ws);
   const paused=await page.evaluate(()=>({rows:cards[1].cjCipherRows?.length||0,verified:cards[1].cjCipherVerified,raw:cards[1].cjHistoryRaw,timers:!!(cards[1].healthTimer||cards[1].pinger||cards[1].countdownTimer)}));assert.deepEqual(paused,{rows:0,verified:null,raw:null,timers:false});
   await page.locator('.layout button[data-l="two"]').click();
   await page.waitForFunction(()=>cards[1].data.length===500&&cards[1].ws?.readyState===1&&cards[1].cjCipherRows?.length>=480);
   const resumed=await page.evaluate(()=>{const o=cards[1];return {symbol:o.el.querySelector('.sym').value,tf:o.interval,last:o.data.at(-1).time,checked:o.el.querySelector('[data-x="cipher"]').checked,unique:new Set(o.data.map(b=>b.time)).size===o.data.length};});assert.equal(resumed.symbol,before.symbol);assert.equal(resumed.tf,before.tf);assert.ok(resumed.checked&&resumed.unique&&resumed.last>=before.last);assert.ok(c.klineRequests()>=initial+3);
   await page.evaluate(()=>{setL('four');setL('one');});
   await page.waitForFunction(()=>cards.slice(1).every(o=>o.cjSuspended&&!o.ws&&!o.data.length&&!o.cjLoading));
   return {before,resumed,after:await resourceSnapshot(c)};
  });
  await check(label+' watchlist search',async()=>{
   await card.locator('.watchBtn').click();await card.locator('.watchSearch').fill('BTCUSDT');
   const count=await card.locator('.watchItem').count();assert.ok(count>0);
   await card.locator('.watchBtn').click();return count;
  });
  await check(label+' indicator menu and render',async()=>{
   await card.locator('.indBtn').click();
   for(const k of ['vector','speed','momfusion','frank'])await card.locator('input[data-x="'+k+'"]').check();
   const info=await page.evaluate(()=>({selected:[...cards[0].el.querySelectorAll('input[data-x]:checked')].map(x=>x.dataset.x),momentum:!!cards[0].momCh,frank:!!cards[0].frankCh}));
   assert.ok(info.momentum&&info.frank);
   for(const k of ['vector','speed','momfusion','frank'])await card.locator('input[data-x="'+k+'"]').uncheck();
   await card.locator('.indBtn').click();return info;
  });
  for(const tf of ['30m','1d'])await check(label+' timeframe '+tf,async()=>{
   await card.locator('.tf').selectOption(tf);
   await page.waitForFunction(tf=>cards[0].interval===tf&&cards[0].cjHistoryQuality&&cards[0].data.length>0,tf);
   const quality=await page.evaluate(()=>({quality:cards[0].cjHistoryQuality.status,count:cards[0].data.length}));assert.equal(quality.quality,'CLEAN_RAW');return quality;
  });
  await check(label+' Cipher original pane on five verified timeframes',async()=>{
   await card.locator('.indBtn').click();await card.locator('input[data-x="cipher"]').check();await card.locator('.indBtn').click();
   const results=[];
   for(const tf of ['15m','30m','1h','4h','1d']){
    await card.locator('.tf').selectOption(tf);
    await page.waitForFunction(tf=>cards[0].interval===tf&&cards[0].cjCipherRows?.length>=480,tf,{timeout:15000});
    const v=await page.evaluate(async()=>{
     const o=cards[0],m=await import('./backtest/agents/cj-cipher-wavetrend-v1.mjs');
     const cutoff=bucketTime(Math.floor(Date.now()/1000),o.interval),closed=o.data.filter(b=>b.time<cutoff),rows=o.cjCipherRows;
     const expected=m.calculateCjCipherWaveTrend(closed);
     const dots=o.cipherSeries.wt2.markers(),values=o.cipherSeries.wt1.data();
     return {tf:o.interval,rows:rows.length,identical:JSON.stringify(rows)===JSON.stringify(expected),green:dots.filter(d=>d.color==='#39ff88').length,red:dots.filter(d=>d.color==='#ff5c78').length,dots:dots.length,expectedDots:expected.filter(x=>x.dotColor).length,closedOnly:dots.every(d=>d.time<cutoff),aligned:JSON.stringify(values.filter(v=>Number.isFinite(v.value)).map(v=>({time:v.time,value:v.value})))===JSON.stringify(expected.map(v=>({time:v.time,value:v.wt1}))),seriesCount:values.length,chartCount:o.data.length,visible:o.el.querySelector('.cipherPane').getBoundingClientRect().height>0};
    });
    assert.equal(v.tf,tf);assert.ok(v.identical&&v.closedOnly&&v.aligned&&v.visible,JSON.stringify(v));assert.ok(v.green>0&&v.red>0);assert.equal(v.dots,v.expectedDots);results.push(v);
   }
   return results;
  });
  await check(label+' Cipher intrabar and rollover evidence',async()=>{
   await card.locator('.tf').selectOption('15m');
   await page.waitForFunction(()=>cards[0].interval==='15m'&&cards[0].cjCipherRows?.length>=480);
   const pre=await page.evaluate(()=>{
    const o=cards[0];stopLive(o);const before=JSON.stringify(o.cjCipherRows),bar=o.data.at(-1),oldClose=bar.close;
    bar.close=oldClose+.2;renderCipher(o);const intrabarUnchanged=JSON.stringify(o.cjCipherRows)===before;bar.close=oldClose;
    const now=Date.now;window.cjTestRestoreClock=()=>{Date.now=now};Date.now=()=> (bar.time+intervalSeconds(o.interval))*1000+1000;
    renderCipher(o);return {intrabarUnchanged,waiting:JSON.stringify(o.cjCipherRows)===before,oldRows:o.cjCipherRows.length,target:bar.time};
   });
   assert.ok(pre.intrabarUnchanged&&pre.waiting);
   try{
    await page.waitForFunction(t=>cards[0].cjCipherRows?.at(-1)?.time===t,pre.target,{timeout:15000});
    const after=await page.evaluate(()=>({rows:cards[0].cjCipherRows.length,through:cards[0].cjCipherVerified.at(-1).time}));
    assert.equal(after.rows,pre.oldRows+1);assert.equal(after.through,pre.target);return {...pre,...after};
   }finally{await page.evaluate(()=>window.cjTestRestoreClock?.());}
  });
  await check(label+' Cipher toggle cleanup',async()=>{
   await card.locator('.indBtn').click();await card.locator('input[data-x="cipher"]').uncheck();await card.locator('.indBtn').click();
   assert.ok(await page.evaluate(()=>!cards[0].cipherCh&&!cards[0].cjCipherRows.length));
   assert.ok(!(await card.locator('.cipherPane').isVisible()));
  });
  await check(label+' five indicators together / symbol navigation',async()=>{
   await card.locator('.indBtn').click();
   for(const k of ['vector','speed','momfusion','frank','cipher'])await card.locator('input[data-x="'+k+'"]').check();
   await card.locator('.indBtn').click();
   const first=await page.evaluate(async()=>{
    const o=cards[0];o.el.querySelector('.sym').innerHTML='<option selected>ETHUSDT</option>';o.el.querySelector('.tf').value='1h';
    const p=load(o),cleared=o.data.length===0&&o.cs.data().length===0&&o.cs.markers().length===0&&!o.cjCipherRows?.length&&(!o.momSeries||o.momSeries.data().length===0)&&(!o.frankMain||o.frankMain.data().length===0);
    await p;return {cleared,source:o.historySource,count:o.data.length,last:o.data.at(-1)?.close};
   });assert.ok(first.cleared&&first.source.startsWith('Bitunix')&&first.count===500&&first.last>190&&first.last<210,JSON.stringify(first));
   await page.waitForFunction(()=>cards[0].cjCipherRows?.length>=480);
   const back=await page.evaluate(async()=>{
    const o=cards[0];o.el.querySelector('.sym').innerHTML='<option selected>BTCUSDT</option>';
    const p=load(o),cleared=o.data.length===0&&o.cs.data().length===0&&o.cs.markers().length===0&&!o.cjCipherRows?.length&&o.momSeries.data().length===0&&o.frankMain.data().length===0;
    await p;const ts=new Set(o.data.map(b=>b.time));return {cleared,count:o.data.length,last:o.data.at(-1)?.close,allFive:!!o.momCh&&!!o.frankCh&&!!o.cipherCh&&['vector','speed','momfusion','frank','cipher'].every(k=>o.el.querySelector('[data-x="'+k+'"]').checked),aligned:[o.momSeries,o.frankMain,o.cipherSeries.wt1].every(s=>s.data().every(b=>ts.has(b.time)))};
   });assert.ok(back.cleared&&back.allFive&&back.aligned&&back.count===500&&back.last>90&&back.last<110,JSON.stringify(back));
   return {first,back};
  });
  await check(label+' websocket disconnect and repeated kline after reconnect',async()=>{
   const waitSocket=async(after=-1)=>{for(let i=0;i<100;i++){let ix=sockets.findLastIndex((s,j)=>j>after&&!s.closed&&s.symbol==='BTCUSDT'&&s.channel==='market_kline_60min');if(ix>=0)return ix;await new Promise(r=>setTimeout(r,50));}throw Error('missing subscribed websocket');};
   const ix=await waitSocket();
   const before=await page.evaluate(()=>{const o=cards[0];return {last:{...o.data.at(-1)},count:o.data.length,wsToken:o.wsToken};});
   sockets[ix].ws.close({code:1000,reason:'fixture reconnect'});
   const next=await waitSocket(ix);
   const bar=before.last,packet=JSON.stringify({symbol:'BTCUSDT',ch:'market_kline_60min',data:[{time:bar.time*1000,o:bar.open,h:bar.high,l:bar.low,c:bar.close+.05,b:bar.volume}]});
   sockets[next].ws.send(packet);sockets[next].ws.send(packet);
   await page.waitForFunction(v=>Math.abs(cards[0].data.at(-1)?.close-v)<1e-8,bar.close+.05);
   const after=await page.evaluate(()=>{const o=cards[0],times=o.data.map(b=>b.time);return {count:times.length,unique:new Set(times).size===times.length,sorted:times.every((t,i)=>i===0||t>times[i-1]),last:times.at(-1),series:o.cs.data().length};});
   assert.ok(after.unique&&after.sorted&&after.count===before.count&&after.series===after.count&&after.last===before.last.time,JSON.stringify(after));return after;
  });
  await check(label+' fullscreen toggle',async()=>{
   await page.locator('.layout button[data-l="two"]').click();await page.waitForFunction(()=>cards[1].ws?.readyState===1&&cards[1].data.length===500);
   await card.locator('.fs').click();assert.ok(await card.evaluate(e=>e.classList.contains('fullscreen')));await page.waitForFunction(()=>cards[1].cjSuspended&&!cards[1].ws&&!cards[1].data.length);
   await card.locator('.fs').click();assert.ok(!await card.evaluate(e=>e.classList.contains('fullscreen')));await page.waitForFunction(()=>cards[1].ws?.readyState===1&&cards[1].data.length===500);await page.locator('.layout button[data-l="one"]').click();
  });
  await check(label+' scanner open',async()=>{
   await card.locator('.scanBtn').click();assert.ok(await card.locator('.scanDrawer').isVisible());
   await card.locator('.scanList [data-s="BTCUSDT"]').waitFor({state:'visible'});
   assert.match(await card.locator('.scanList [data-s="BTCUSDT"]').innerText(),/Bitunix/);
   await card.locator('.scanMode').click();
   await page.waitForFunction(()=>cards[0].el.querySelectorAll('.scanList .scanRow.signal').length===2,null,{timeout:15000});
   const result=await card.locator('.scanList .scanRow.signal').evaluateAll(es=>es.map(e=>e.dataset.s).sort());
   assert.deepEqual(result,['BTCUSDT','ETHUSDT']);
   assert.match(await card.locator('.scanMeta').innerText(),/bougies fermées.*1 exclu/);
   await card.locator('.scanBtn').click();return result;
  });
  await ctx.close();
 }
}finally{await browser.close();report.status=report.checks.some(c=>c.status==='FAIL')||report.pageErrors.length?'FAIL_OR_INCOMPLETE':'FIXTURE_SMOKE_PASS';await writeFile('cj-beta-ui-audit.json',JSON.stringify(report,null,2));console.log('CJ_BETA_AUDIT '+JSON.stringify(report));if(report.status!=='FIXTURE_SMOKE_PASS')process.exitCode=1;}
