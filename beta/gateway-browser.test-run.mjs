import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {createBetaServer,newInvite,parseAccounts} from './gateway.mjs';
const invite=newInvite(),accounts=parseAccounts(JSON.stringify({tester:invite.sha256}));
const steps={'15m':900,'30m':1800,'1h':3600,'4h':14400,'1d':86400};
let upstream=0,attempts=0,reviewAvailable=false,reviewCalls=0;const seen=new Map();
const server=await createBetaServer({accounts,requireHttps:false,reviewSecret:'a'.repeat(64),reviewFetch:async(url,opts)=>{
 assert.equal(url,'https://cryptojuju-api.onrender.com/internal/beta/call-review');assert.equal(opts.headers.authorization,'Bearer '+'a'.repeat(64));const {actor,record}=JSON.parse(opts.body);assert.equal(actor,'tester');reviewCalls++;if(!reviewAvailable)return new Response('{}',{status:503});
 const duplicate=seen.has(record.id);seen.set(record.id,record);return Response.json({stored:true,id:record.id,payloadSha256:createHash('sha256').update(JSON.stringify(record)).digest('hex'),status:'PENDING_REVIEW',receivedAt:new Date().toISOString(),duplicate},{status:duplicate?200:201});
},fetchImpl:async url=>{
 upstream++;const u=new URL(url),tf=u.searchParams.get('interval'),step=steps[tf]||900,end=Number(u.searchParams.get('endTime'))||Date.now(),last=Math.floor(end/1000/step)*step;
 const data=Array.from({length:200},(_,i)=>{const time=last-(199-i)*step,v=100+Math.sin(time/step/7)*4;return {time:time*1000,open:v,high:v+2,low:v-2,close:v+.1,volume:1000};});
 return new Response(JSON.stringify({code:0,data}),{headers:{'content-type':'application/json'}});
}});
server.listen(0,'127.0.0.1');await once(server,'listening');const url='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const ctx=await browser.newContext({httpCredentials:{username:'tester',password:invite.token},locale:'fr-CA',timezoneId:'America/Toronto',viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 await ctx.routeWebSocket('**/*',ws=>ws.onMessage(()=>{}));
 await ctx.route('**/api/bitunix/proxy?*',async route=>{attempts++;if(attempts===1)return route.fulfill({status:429,headers:{'retry-after':'2','content-type':'application/json'},body:'{"error":"MARKET_BUSY"}'});return route.continue();});
 const page=await ctx.newPage(),errors=[],external=[];
 page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>{if(!r.url().startsWith(url+'/'))external.push(r.url())});
 await page.goto(url+'/',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>typeof cards!=='undefined'&&cards[0].data.length===500,null,{timeout:30000});
 const state=await page.evaluate(()=>({symbols:WATCHLIST.map(x=>x.symbol),tfs:Object.values(frames),bars:cards[0].data.length,hidden:cards.slice(1).every(o=>o.cjSuspended),health:document.querySelector('#apiHealth').textContent}));
 assert.deepEqual(state.symbols,['BTCUSDT','ETHUSDT','SOLUSDT']);assert.equal(state.tfs.length,5);assert.ok(state.hidden);
 assert.ok(await page.locator('#grid .card').first().locator('input[data-x="watchstate"]').isDisabled());
 await page.locator('#grid .card').first().locator('.indBtn').click();await page.locator('#grid .card').first().locator('input[data-x="cipher"]').check();
 await page.waitForFunction(()=>cards[0].cjCipherRows?.length>=480,null,{timeout:15000});
 const diagnostics=await page.evaluate(()=>{
  const result=runDeterministicRegression();
  const watch=WATCHLIST.pop();
  const before30=frames["30m"];frames["30m"]="15m";
  let negative;
  try{const bad=runDeterministicRegression();negative=bad.tests.filter(x=>!x.ok).map(x=>x.name);}
  finally{WATCHLIST.push(watch);frames["30m"]=before30;}
  const restored=runDeterministicRegression();
  return {total:result.tests.length,failed:result.tests.filter(x=>!x.ok).map(x=>x.name),negative,restoredFail:restored.fail,green:document.querySelector("#regHealth").classList.contains("ok")};
 });
 assert.deepEqual(diagnostics.failed,[],JSON.stringify(diagnostics));
 assert.deepEqual(diagnostics.negative.sort(),["Frames","Watchlist"]);
 assert.equal(diagnostics.restoredFail,0);assert.ok(diagnostics.green);
 console.log("CJ_BETA_AUTOTEST_SCOPE "+JSON.stringify(diagnostics));
 await page.locator('#grid .card').first().locator('.cjReviewButton').click();
 await page.getByRole('button',{name:'Choisir original'}).click();
 const picker=page.getByLabel('Heure de la chandelle fermée');
 const options=await picker.locator('option').count();assert.ok(options>=480);
 const pickerGeometry=()=>page.evaluate(()=>{
  const r=document.querySelector('.cjReviewPick').getBoundingClientRect(),chart=cards[0].el.querySelector('.chart').getBoundingClientRect();
  return {top:r.top,bottom:r.bottom,axisTop:chart.bottom-30,width:r.width,viewportWidth:innerWidth};
 });
 const top=await pickerGeometry();assert.ok(top.top>=0&&top.top<20&&top.bottom<top.axisTop&&top.width<=top.viewportWidth,JSON.stringify(top));
 const originalOptions=await picker.locator('option').count();
 await page.getByRole('button',{name:'Déplacer le sélecteur'}).click();
 const lower=await pickerGeometry();assert.ok(lower.top>top.top&&lower.bottom<lower.axisTop,JSON.stringify(lower));assert.equal(await picker.locator('option').count(),originalOptions);
 await page.getByRole('button',{name:'Déplacer le sélecteur'}).click();
 assert.ok((await pickerGeometry()).top<20);
 console.log('CJ_CALL_REVIEW_PICKER_GEOMETRY '+JSON.stringify({top,lower,axisUncovered:true}));

 await picker.selectOption({index:3});
 await page.getByRole('button',{name:'Enregistrer brouillon'}).click();
 await page.waitForFunction(()=>!document.querySelector('.cjReviewDialog button:disabled')||[...document.querySelectorAll('.cjReviewDialog button')].find(b=>b.textContent==='Synchroniser les brouillons')?.disabled===false);
 const draft=await page.evaluate(()=>JSON.parse(localStorage.getItem('cryptojuju.beta.call-review.drafts.v1')||'[]'));
 assert.equal(draft.length,1);assert.equal(draft[0].status,'PENDING_REVIEW');assert.ok(draft[0].original&&draft[0].desired===null);
 await page.getByRole('button',{name:'Afficher export JSON'}).click();
 assert.match(await page.getByLabel('Export JSON des brouillons').inputValue(),/HUMAN_REPORTED/);
 await page.getByRole('button',{name:'Fermer',exact:true}).click();
 // Second review: both timestamps survive moving the selector, with actual time order.
 await page.locator('#grid .card').first().locator('.cjReviewButton').click();
 await page.getByLabel('Évaluation',{exact:true}).selectOption('late');
 await page.getByRole('button',{name:'Choisir original'}).click();
 await picker.selectOption({index:3});
 await page.getByRole('button',{name:'Choisir souhaité'}).click();
 await page.getByRole('button',{name:'Déplacer le sélecteur'}).click();
 await picker.selectOption({index:5});
 await page.getByRole('button',{name:'Enregistrer brouillon'}).click();
 await page.waitForFunction(()=>!document.querySelector('.cjReviewDialog button:disabled')||[...document.querySelectorAll('.cjReviewDialog button')].find(b=>b.textContent==='Synchroniser les brouillons')?.disabled===false);
 const moved=await page.evaluate(()=>JSON.parse(localStorage.getItem('cryptojuju.beta.call-review.drafts.v1')));
 assert.equal(moved.length,2);assert.equal(moved[1].rating,'late');assert.equal(moved[1].original.time-moved[1].desired.time,1800);
 await page.getByRole('button',{name:'Fermer',exact:true}).click();
 console.log('CJ_CALL_REVIEW_TWO_CANDLES '+JSON.stringify({count:moved.length,delta:1800,localOnly:true}));
 reviewAvailable=true;
 await page.locator('#grid .card').first().locator('.cjReviewButton').click();
 await page.getByRole('button',{name:'Synchroniser les brouillons'}).click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('cryptojuju.beta.call-review.drafts.v1')||'[]').length===0);
 const synced=await page.evaluate(()=>JSON.parse(localStorage.getItem('cryptojuju.beta.call-review.confirmed.v1')||'[]'));
 assert.equal(synced.length,2);assert.equal(seen.size,2);assert.equal(reviewCalls,4);assert.deepEqual(synced.map(x=>x.record.id),moved.map(x=>x.id));assert.ok(synced.every(x=>x.receipt.stored));
 await page.getByRole('button',{name:'Afficher export JSON'}).click();
 assert.equal(JSON.parse(await page.getByLabel('Export JSON des brouillons').inputValue()).length,2);
 await page.getByRole('button',{name:'Fermer',exact:true}).click();
 console.log('CJ_CALL_REVIEW_SYNC_FIXTURE '+JSON.stringify({synced:2,retainedOnFailure:true,exportPreserved:true,actorServerBound:true}));


 console.log('CJ_CALL_REVIEW_DRAFT_FIXTURE '+JSON.stringify({count:draft.length,status:draft[0].status,localOnly:true}));
 assert.equal(attempts,4);assert.equal(upstream,3);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log('CJ_PRIVATE_BETA_BROWSER '+JSON.stringify({status:'PASS',...state,cipher:true,upstream,attempts,externalHttp:external.length,pageErrors:errors.length}));

 // Desktop placement is independent from local receipts and candle picker.
 await page.setViewportSize({width:1280,height:900});
 await page.locator('#grid .card').first().locator('.cjReviewButton').click();
 const dialog=page.locator('.cjReviewDialog'), heading=dialog.locator('h3');
 await page.getByRole('button',{name:'Fenêtre gauche'}).click();
 const left=await dialog.boundingBox();assert.ok(left.x<=12);
 await page.getByRole('button',{name:'Fenêtre droite'}).click();
 const right=await dialog.boundingBox();assert.ok(right.x>left.x+300);
 await page.getByRole('button',{name:'Fenêtre centre'}).click();
 const center=await dialog.boundingBox();assert.ok(Math.abs(center.x+center.width/2-640)<3);
 const h=await heading.boundingBox();await page.mouse.move(h.x+30,h.y+8);await page.mouse.down();await page.mouse.move(h.x+170,h.y+28,{steps:8});await page.mouse.up();
 const movedDialog=await dialog.boundingBox();assert.ok(movedDialog.x>center.x+100);
 await page.mouse.move(movedDialog.x+30,movedDialog.y+16);await page.mouse.down();await page.mouse.move(2,2,{steps:8});await page.mouse.up();
 const clamped=await dialog.boundingBox();assert.ok(clamped.x>=0&&clamped.y>=0);
 await page.setViewportSize({width:390,height:844});
 await page.waitForFunction(()=>!matchMedia('(min-width:760px)').matches);
 assert.equal(await page.getByRole('button',{name:'Fenêtre gauche'}).isVisible(),false);
 const mobile=await dialog.boundingBox();assert.ok(mobile.x>=0&&mobile.x+mobile.width<=391);
 const kept=await page.evaluate(()=>JSON.parse(localStorage.getItem('cryptojuju.beta.call-review.confirmed.v1')||'[]'));
 assert.equal(kept.length,2);assert.deepEqual(errors,[]);
 console.log('CJ_REVIEW_DIALOG_PLACEMENT '+JSON.stringify({left,right,center,movedDialog,clamped,mobile,receiptsKept:kept.length}));
 await ctx.close();
}finally{await browser.close();await new Promise(r=>server.close(r));}
