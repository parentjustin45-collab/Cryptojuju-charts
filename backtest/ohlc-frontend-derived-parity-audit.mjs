/* DEV-only, END-TO-END provenanced Bitunix history parity in real Chromium.
 * 480 CLOSED BTCUSDT 15m/1h/4h candles per TF, up to 500 chart bars:
 *  - original REST payload preserved in actual frontend, byte-for-price parity
 *    with independently queried official Bitunix public REST;
 *  - EXACTLY the historical OHLC-derived envelope validated by the shared
 *    research engine, not arbitrary normalization;
 *  - chart LightweightCharts series EXACTLY matches indicator input o.data;
 *  - no missing or duplicated closed buckets; blocked unknown defects.
 * Neither Bitunix REST path is an independent TradingView price feed.
 */
import {spawn} from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {calculateCjCipherWaveTrend} from './agents/cj-cipher-wavetrend-v1.mjs';
import assert from 'node:assert/strict';
import {makeBitunixFetchPage} from './bitunix-adapter.mjs';
import {normalizeCandles,publicQuality,STEP_MS} from './ohlc-parity-core.mjs';
import {normalizeBitunixOpenEnvelope} from './ohlc-bitunix-open-envelope.mjs';
const cipherScope=process.env.CJ_AUDIT_SCOPE==='BETA_CIPHER_LIVE';
const SYMBOL=process.env.CJ_SYMBOL||'BTCUSDT',betaScope=process.env.CJ_AUDIT_SCOPE==='BETA_30M_DAILY',TFS=cipherScope?['15m','30m','1h','4h','1d']:betaScope?['30m','1d']:['15m','1h','4h'],N=480;
if(!['BTCUSDT','ETHUSDT','SOLUSDT'].includes(SYMBOL))throw Error('Unsupported audited symbol');
const at=Date.now(),iso=t=>new Date(t).toISOString(),sleep=ms=>new Promise(r=>setTimeout(r,ms));
const result={protocol:'CJ_DEV_REAL_FRONTEND_DERIVED_OHLC_PARITY_V1',branch:betaScope?'dev/beta-audit-v1.26.0':'dev/v1.26.0',auditScope:cipherScope?'BETA_CIPHER_LIVE':betaScope?'BETA_30M_DAILY':'ORIGINAL',
 startedUTC:iso(at),symbol:SYMBOL,closedBarsEach:N,source:'Bitunix Futures LAST_PRICE',
 noTrading:true,mainUnchanged:true,
 independence:'Bitunix official REST and CryptoJuju proxy come from SAME EXCHANGE; no independent TradingView validation',
 timeframes:[],errors:[],status:'PENDING'};
const base='http://127.0.0.1:18886',direct=makeBitunixFetchPage({
 fetchImpl:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(18000),cache:'no-store'})
});
let server=null,browser=null;
async function fetch480(tf,w){
 const out=[],errors=[];
 for(let t=w.startTime;t<w.endTime;t+=170*w.intervalMs){
  const to=Math.min(w.endTime,t+170*w.intervalMs);let done=false;
  for(let i=0;i<2;i++){
   try{out.push(...await direct({symbol:SYMBOL,interval:tf,startTime:t,endTime:to,limit:200}));
    done=true;break}
   catch(e){if(i===1)errors.push({utc:iso(t),message:String(e?.message??e)});
    else await sleep(400)}
  }
  if(!done)continue;
 }
 return {out,errors};
}
function eqBar(a,b){
 return a&&b&&['open','high','low','close'].every(k=>
  Number.isFinite(Number(a[k]))&&Number.isFinite(Number(b[k]))&&
  Math.abs(Number(a[k])-Number(b[k]))<=0.011);
}
const toMs=x=>({...x,time:Number(x.time)*1000});
try{
 server=spawn('python3',['-m','http.server','18886','--bind','127.0.0.1'],
  {cwd:process.cwd(),stdio:'ignore'});
 let up=false;
 for(let i=0;i<80;i++){try{if((await fetch(base+'/index.html',{signal:AbortSignal.timeout(1500)})).ok){up=true;break}}catch{}
  await sleep(120)}
 if(!up)throw Error('Could not start real development frontend');
 browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:'fr-CA',timezoneId:'America/Toronto',serviceWorkers:'block'});
 const page=await ctx.newPage();page.on('pageerror',e=>result.errors.push('Browser page error '+String(e)));
 await page.route('**/lightweight-charts@4.2.2/dist/lightweight-charts.standalone.production.js',r=>
  r.fulfill({path:'node_modules/lightweight-charts/dist/lightweight-charts.standalone.production.js',contentType:'text/javascript'}));
 await page.goto(base+'/index.html?cjdiag=1',{waitUntil:'domcontentloaded',timeout:45000});
 await page.waitForFunction(()=>typeof cards!=='undefined'&&cards[0]?.cs&&cards[0]?.el,{timeout:30000});
 if(cipherScope){
  // A controlled navigation with real REST, not an independent OHLC re-audit.
  // Disable websocket packets during the historical snapshot to isolate calculation.
  await page.evaluate(()=>{for(const o of cards)stopLive(o);});
  await page.routeWebSocket('**/*',ws=>ws.onMessage(()=>{}));
  const cases=[...TFS.map(tf=>({symbol:'BTCUSDT',tf})),{symbol:'ETHUSDT',tf:'1h'},{symbol:'SOLUSDT',tf:'1h'},{symbol:'BTCUSDT',tf:'1h'}];
  for(const {symbol,tf} of cases){
   const out={symbol,tf,status:'PENDING'};result.timeframes.push(out);
   try{
    const snap=await page.evaluate(async({tf,symbol})=>{
     const o=cards[0];stopLive(o);o.el.querySelector('.sym').innerHTML='<option selected>'+symbol+'</option>';o.el.querySelector('.tf').value=tf;
     for(const key of ['vector','speed','frank','momfusion','cipher'])o.el.querySelector('[data-x="'+key+'"]').checked=true;
     await load(o);stopLive(o);
     // Wait only for the exact module imported by the existing UI.
     for(let i=0;i<80&&(!cjCipherModule||!o.cjCipherRows?.length);i++)await new Promise(r=>setTimeout(r,50));
     const chart=o.data.map(b=>({...b})),cutoff=bucketTime(Math.floor(Date.now()/1000),tf);
     const finiteSeries=s=>s.data().filter(v=>Number.isFinite(v.value)).map(v=>({time:v.time,value:v.value}));
     const allTimes=new Set(chart.map(b=>b.time));
     const ownMarkers=vectorAIT(chart,tf).markers,actualMarkers=o.cs.markers();
     return {symbol,tf,source:o.historySource,quality:o.cjHistoryQuality?.status,chart,cutoff,rows:o.cjCipherRows,
      series:{wt1:finiteSeries(o.cipherSeries.wt1),wt2:finiteSeries(o.cipherSeries.wt2),delta:finiteSeries(o.cipherSeries.delta)},
      dots:o.cipherSeries.wt2.markers().map(d=>({time:d.time,color:d.color})),
      allFive:['vector','speed','frank','momfusion','cipher'].every(k=>o.el.querySelector('[data-x="'+k+'"]').checked)&&!!o.frankCh&&!!o.momCh&&!!o.cipherCh,
      vectorMatches:JSON.stringify(actualMarkers)===JSON.stringify(ownMarkers),
      unique:allTimes.size===chart.length,sorted:chart.every((b,i)=>i===0||b.time>chart[i-1].time),
      oscillatorTimes:[o.momSeries,o.frankMain].every(s=>s.data().every(b=>allTimes.has(b.time))),
      visible:o.el.querySelector('.cipherPane').getBoundingClientRect().height>0};
    },{symbol,tf});
    const closed=snap.chart.filter(b=>b.time<snap.cutoff),expected=calculateCjCipherWaveTrend(closed);
    const expectedSeries=k=>expected.filter(v=>Number.isFinite(v[k])).map(v=>({time:v.time,value:v[k]}));
    assert.ok(snap.source.startsWith('Bitunix')&&['CLEAN_RAW','DERIVED_WITH_RAW_PROVENANCE'].includes(snap.quality));
    assert.ok(closed.length>=480&&snap.allFive&&snap.unique&&snap.sorted&&snap.oscillatorTimes&&snap.visible);
    assert.deepEqual(snap.rows,expected);
    for(const [k,v] of [['wt1','wt1'],['wt2','wt2'],['delta','displayWaveDifference']])assert.deepEqual(snap.series[k],expectedSeries(v));
    assert.deepEqual(snap.dots,expected.filter(x=>x.dotColor).map(x=>({time:x.time,color:x.dotColor==='lime'?'#39ff88':'#ff5c78'})));
    assert.ok(snap.vectorMatches);
    Object.assign(out,{status:'PASS_CIPHER_REAL_REST',closed:closed.length,green:snap.dots.filter(d=>d.color==='#39ff88').length,red:snap.dots.filter(d=>d.color==='#ff5c78').length,source:snap.source,quality:snap.quality,allFive:true,vectorMatches:true,unique:true,sorted:true,exactSeries:true});
   }catch(e){out.status='FAIL';out.error=String(e.message).slice(0,700);}
   console.log('CIPHER_REAL_CASE '+JSON.stringify(out));
  }
 }else for(const tf of TFS){
  const step=STEP_MS[tf],open=Math.floor(at/step)*step;
  const w={startTime:open-step-(N*step),endTime:open-step,intervalMs:step};
  const out={tf,expected:N,fromUTC:iso(w.startTime),toExclusiveUTC:iso(w.endTime),
   issues:[],status:'PENDING'};result.timeframes.push(out);
  const fetched=await fetch480(tf,w);
  out.issues.push(...fetched.errors.map(x=>({...x,type:'FETCH_ERROR'})));
  let front;
  try{
   front=await page.evaluate(async({tf,symbol})=>{
    const o=cards[0],sym=o.el.querySelector('.sym');
    sym.innerHTML='<option selected>'+symbol+'</option>';
    o.el.querySelector('.tf').value=tf;
    o.historySource='';
    await load(o);
    const snap={source:o.historySource,raw:o.cjHistoryRaw,
     data:o.data.map(x=>({...x})),series:o.cs.data().map(x=>({...x})),
     quality:o.cjHistoryQuality&&{status:o.cjHistoryQuality.status,
      corrected:o.cjHistoryQuality.corrected,issues:o.cjHistoryQuality.issues,
      checkedClosed:o.cjHistoryQuality.checkedClosed},
     historyLength:o.data.length,feed:o.el.querySelector('.feed')?.textContent};
    stopLive(o);return snap;
   },{tf,symbol:SYMBOL});
  }catch(e){out.issues.push({type:'FRONTEND_ERROR',error:String(e?.stack??e)})}
  if(!front?.raw||front.quality?.status==='BLOCKED'){
   out.status='BLOCKED_FRONTEND_HISTORY';
   out.issues.push({type:'FRONTEND_BLOCKED',quality:front?.quality??null,
    feed:front?.feed??null});continue;
  }
  out.frontend={source:front.source,historyLength:front.historyLength,
   rawLength:front.raw.length,correctedTotal:front.quality?.corrected?.length,
   correctionSamples:front.quality?.corrected?.slice(0,6)};
  const rawData=front.raw.map(toMs),visible=front.data.map(toMs),
   series=front.series.map(toMs);
  const raw=normalizeCandles(rawData,w,'frontendOriginalREST');
  const derived=normalizeCandles(visible,w,'frontendDerivedChart');
  const visibleSeries=normalizeCandles(series,w,'lightweightChartsVisible');
  const reference=normalizeCandles(fetched.out,w,'BitunixOfficialREST');
  out.quality={original:publicQuality(raw),derived:publicQuality(derived),
   series:publicQuality(visibleSeries),reference:publicQuality(reference)};
  const independent=normalizeBitunixOpenEnvelope(rawData.filter(b=>b.time<open),{intervalMs:step});
  out.engine={status:independent.status,corrected:independent.changes.length,
   issues:independent.issues.slice(0,8)};
  const correctedByTime=new Map(independent.changes.map(c=>[c.time,c]));
  const engineByTime=new Map(independent.candles.map(c=>[c.time,c]));
  out.audit={sourcePriceDiscrepancies:0,chartVsEngineDiscrepancies:0,
   seriesVsChartDiscrepancies:0,invalidBarsWithoutVerifiedCorrection:0,
   correctedClosedBars:0,cleanClosedBars:0};
  for(let t=w.startTime;t<w.endTime;t+=step){
   const bitunix=reference.bars.get(t),source=raw.bars.get(t),
    chart=derived.bars.get(t),seriesBar=visibleSeries.bars.get(t),
    engine=engineByTime.get(t);
   if(!eqBar(bitunix,source)){out.audit.sourcePriceDiscrepancies++;
    if(out.issues.length<10)out.issues.push({type:'RAW_NOT_EQUAL_OFFICIAL_BITUNIX',utc:iso(t),source,bitunix})}
   if(!eqBar(chart,engine)){out.audit.chartVsEngineDiscrepancies++;
    if(out.issues.length<10)out.issues.push({type:'CHART_NOT_EQUAL_VALIDATED_ENGINE',utc:iso(t),chart,engine})}
   if(!eqBar(chart,seriesBar)){out.audit.seriesVsChartDiscrepancies++;
    if(out.issues.length<10)out.issues.push({type:'CHART_SERIES_NOT_EQUAL_CHART_DATA',utc:iso(t)})}
   const isInvalid=reference.badTimes.has(t);
   if(isInvalid){
    const change=correctedByTime.get(t);
    if(change&&eqBar(change.original,bitunix)&&eqBar(change.derived,chart))
     out.audit.correctedClosedBars++;
    else out.audit.invalidBarsWithoutVerifiedCorrection++;
   }else out.audit.cleanClosedBars++;
  }
  if(!String(front.source).startsWith('Bitunix'))
   out.issues.push({type:'UNEXPECTED_SOURCE',source:front.source});
  if(front.historyLength<480)out.issues.push({type:'TOO_FEW_CHART_BARS',count:front.historyLength});
  if(front.quality.issues.length)out.issues.push({type:'FRONTEND_QUALITY_BLOCKED',items:front.quality.issues});
  // A first displayed bar may need its real preceding REST candle.
  // The frontend fetched and verified that anchor, then retained only 500.
  // The independent 500-bar replay cannot re-check that boundary without
  // the 501st candle; it must still match for all 480 audited CLOSED bars.
  const firstRawMs=Number(front.raw[0]?.time)*1000;
  const anchorOnlyOutsideAudit=independent.status==='BLOCKED'&&
   independent.issues.length===1&&
   independent.issues[0].time===firstRawMs&&firstRawMs<w.startTime&&
   independent.issues[0].reason==='UNCONFIRMED_OPEN_ENVELOPE'&&
   front.quality?.status!=='BLOCKED'&&front.quality?.issues?.length===0&&
   front.quality?.corrected?.some(c=>c.time*1000===firstRawMs&&
    eqBar(c.raw,front.raw[0])&&eqBar(c.derived,front.data[0]));
  out.engine.frontendRealAnchorValidated=anchorOnlyOutsideAudit;
  if(independent.status==='BLOCKED'&&!anchorOnlyOutsideAudit)
   out.issues.push({type:'SHARED_ENGINE_CANNOT_VALIDATE',issues:independent.issues.slice(0,6)});
  if(Object.values(out.audit).some((n,i)=>i<4&&n>0))
   out.issues.push({type:'AUDIT_NUMERIC_DISCREPANCIES',summary:out.audit});
  if(out.quality.derived.quality!=='CLEAN'||out.quality.series.quality!=='CLEAN')
   out.issues.push({type:'DERIVED_OR_SERIES_NOT_CLEAN'});
  if(out.quality.original.missing||out.quality.reference.missing||out.quality.reference.duplicates)
   out.issues.push({type:'MISSING_OR_DUPLICATE_ORIGINAL'});
  if(betaScope){
   // Real chart history already fetched above; use the same cached raw input
   // rather than issuing another 40-symbol scan on the live API.
   try{
    out.scanner=await page.evaluate(async({tf,symbol})=>{
     const h=historyCache.get(symbol+'|'+tf);
     if(!h)throw Error('Missing real cached Bitunix history');
     const s=await cjValidatedScannerHistory(h,symbol,tf),cutoff=bucketTime(Math.floor(Date.now()/1000),tf);
     const expected=cards[0].data.filter(b=>b.time<cutoff);
     return {closed:s.length,identical:JSON.stringify(s)===JSON.stringify(expected),source:h.source,onlyClosed:s.every(b=>b.time<cutoff)};
    },{tf,symbol:SYMBOL});
    if(!out.scanner.identical||!out.scanner.onlyClosed||out.scanner.closed<N)out.issues.push({type:'SCANNER_PARITY',details:out.scanner});
   }catch(e){out.issues.push({type:'SCANNER_VALIDATION_ERROR',message:String(e.message)});}
  }
  out.status=out.issues.length?'FAIL':'PASS_DERIVED_WITH_RAW_PROVENANCE';
  console.log('TF '+JSON.stringify({tf,status:out.status,quality:out.quality,audit:out.audit,
   frontend:out.frontend,issues:out.issues}).slice(0,14000));
 }
 if(betaScope&&SYMBOL==='BTCUSDT'){
  try{
   // Only one public ticker request through the existing restricted proxy;
   // validate real payload using the actual scanner parser.
   result.ticker=await page.evaluate(async()=>{
    const target='https://fapi.bitunix.com/api/v1/futures/market/tickers';
    const url=CRYPTOJUJU_API+'/api/bitunix/proxy?url='+encodeURIComponent(target);
    const rows=parse24Rows(await fetchJson(url,12000),'Bitunix');
    return {source:'Bitunix',count:rows.length,selected:rows.filter(r=>['BTCUSDT','ETHUSDT','SOLUSDT'].includes(r.symbol))};
   });
   if(result.ticker.selected.length!==3)result.errors.push('Missing real Bitunix ticker rows for BTC/ETH/SOL');
  }catch(e){result.errors.push('TICKER '+String(e.message));}
  console.log('BETA_TICKER '+JSON.stringify(result.ticker??{status:'ERROR'}));
 }
 await ctx.close();
}catch(e){result.errors.push('FATAL: '+String(e?.stack??e))}
finally{
 result.status=cipherScope?(result.errors.length||result.timeframes.length!==8||result.timeframes.some(x=>x.status!=='PASS_CIPHER_REAL_REST')?'FAIL_OR_INCOMPLETE':'PASS_CIPHER_REAL_REST'):result.errors.length||result.timeframes.length!==TFS.length||result.timeframes.some(x=>x.status!=='PASS_DERIVED_WITH_RAW_PROVENANCE')?'FAIL_OR_INCOMPLETE':'PASS_REAL_FRONTEND_SOURCE_DERIVED_PARITY';
 result.completedUTC=iso(Date.now());
 await writeFile('cj-derived-frontend-parity-report.json',JSON.stringify(result,null,2)+'\n');
 console.log('SUMMARY '+JSON.stringify({status:result.status,frames:result.timeframes.map(x=>({
  tf:x.tf,status:x.status,historyLength:x.frontend?.historyLength,
  rawInvalid:x.quality?.reference?.invalid,derivedInvalid:x.quality?.derived?.invalid,
  corrections:x.audit?.correctedClosedBars,audit:x.audit,scanner:x.scanner,issues:x.issues
 })),errors:result.errors}).slice(0,15000));
 try{await browser?.close()}catch{}
 try{server?.kill()}catch{}
 if(!['PASS_REAL_FRONTEND_SOURCE_DERIVED_PARITY','PASS_CIPHER_REAL_REST'].includes(result.status))process.exitCode=2;
}
