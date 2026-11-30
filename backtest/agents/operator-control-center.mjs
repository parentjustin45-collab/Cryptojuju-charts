/* Private offline operator view of existing Render observations.
 * No network, DB access, scheduler, public endpoint, or evaluation export.
 * Source identity is an operator assertion; hashes verify integrity, not origin. */
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const sha=x=>createHash('sha256').update(x).digest('hex');
const need=(v,m)=>{if(!v)throw Error(m)};
const int=x=>Number.isSafeInteger(x)&&x>=0;
const number=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
const hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const ids=Object.freeze({bitunix_expansion:'Expansion Bitunix',binance_collection:'Archives Binance',older_history:'Historique ancien Bitunix',individual_research:'Recherche individuelle',adaptive_research:'Recherche adaptative'});
const date=x=>typeof x==='string'&&Number.isFinite(Date.parse(x));
const esc=x=>String(x??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const freshness=(at,now)=>{const age=now-Date.parse(at);need(age>=0,'OBSERVATION_FUTURE');return age>20*60000?'STALE':'RECENT_SNAPSHOT';};
export function operatorSnapshot({foreman,audit=null,foremanObservedAt,auditObservedAt=null},{now=Date.now()}={}){
 need(foreman?.status==='FOREMAN_OBSERVATION_VERIFIED'&&foreman.version==='CJ_L6_FOREMAN_SHADOW_V1'&&hex(foreman.reportSha256)&&date(foremanObservedAt),'FOREMAN_SOURCE');
 const {status,reportSha256,paidCalls,...body}=foreman;
 need(sha(JSON.stringify(body))===reportSha256&&body.mode==='OBSERVATION_ONLY'&&body.executedTasks===0&&body.noTrading===true&&body.noPromotion===true&&body.noScheduleChanges===true&&body.noBudgetChanges===true,'FOREMAN_INTEGRITY');
 need(int(body.sample?.sampleMs)&&date(body.slot)&&Date.parse(foremanObservedAt)>=body.sample.sampleMs&&Date.parse(foremanObservedAt)-body.sample.sampleMs<=20*60000,'FOREMAN_TIMESTAMP');
 need(Array.isArray(body.queues)&&body.queues.length===Object.keys(ids).length&&new Set(body.queues.map(q=>q.id)).size===Object.keys(ids).length,'QUEUE_SET');
 const queues=Object.keys(ids).map(id=>{
  const q=body.queues.find(q=>q.id===id);need(q&&typeof q.present==='boolean'&&typeof q.enabled==='boolean','QUEUE_SCOPE');
  if(!q.present)return {id,title:ids[id],present:false,enabled:q.enabled};
  need(['total','complete','pending','retry','blocked','expiredRunning','exhausted','due'].every(k=>int(q[k])&&q[k]<=q.total)&&q.complete+q.pending+q.retry+q.blocked<=q.total,'QUEUE_COUNTS');
  const out={id,title:ids[id],present:true,enabled:q.enabled,total:q.total,complete:q.complete,pending:q.pending,retry:q.retry,blocked:q.blocked,expiredRunning:q.expiredRunning,exhausted:q.exhausted,due:q.due};
  if('verifiedBars'in q){need(int(q.verifiedBars)&&int(q.targetBars)&&q.verifiedBars<=q.targetBars,'QUEUE_BARS');Object.assign(out,{verifiedBars:q.verifiedBars,targetBars:q.targetBars});}return out;
 });
 const p=body.pressure,s=body.storage,b=body.budget;
 need(p&&['NORMAL','CAUTION','HIGH','UNKNOWN'].includes(p.status)&&[p.cpuRatio,p.memoryRatio].every(v=>v===null||number(v)),'PRESSURE_SCOPE');
 need(s&&int(s.dbBytes)&&int(s.configuredBudgetBytes)&&s.configuredBudgetBytes>0&&int(s.thresholdBytes)&&typeof s.warning==='boolean','STORAGE_SCOPE');
 need(b&&int(b.dailyReserved)&&int(b.dailyLimit)&&int(b.monthlyReservedMicros)&&(b.monthlyBudgetMicros===null||int(b.monthlyBudgetMicros))&&int(b.availableReservations)&&['AVAILABLE','BUDGET_LIMIT','NOT_CONFIGURED'].includes(b.status),'BUDGET_SCOPE');
 let auditView=null;
 if(audit!==null){
  need(date(auditObservedAt)&&audit.scope==='BINANCE_FROZEN_AND_BITUNIX_ORIGINAL_COHORT_ONLY'&&hex(audit.planHash)&&int(audit.totalUnits)&&int(audit.pending)&&int(audit.review)&&Array.isArray(audit.counts)&&audit.counts.length<=9,'AUDIT_SCOPE');
  const counts=audit.counts;
  need(counts.every(c=>['BINANCE','BITUNIX_CORE','BITUNIX_OLDER'].includes(c.kind)&&['VERIFIED','PENDING','REVIEW_REQUIRED'].includes(c.status)&&['units','target_bars','verified_bars','excluded_bars'].every(k=>int(c[k]))&&c.verified_bars+c.excluded_bars<=c.target_bars)&&new Set(counts.map(c=>c.kind+'|'+c.status)).size===counts.length,'AUDIT_COUNTS');
  const units=status=>counts.filter(c=>c.status===status).reduce((n,c)=>n+c.units,0),verified=units('VERIFIED');
  need(verified+units('PENDING')+units('REVIEW_REQUIRED')===audit.totalUnits&&units('PENDING')===audit.pending&&units('REVIEW_REQUIRED')===audit.review,'AUDIT_RECONCILE');
  auditView={observedAt:auditObservedAt,freshness:freshness(auditObservedAt,now),total:audit.totalUnits,verified,pending:audit.pending,review:audit.review,verifiedBars:counts.filter(c=>c.status==='VERIFIED').reduce((n,c)=>n+c.verified_bars,0),scope:'Périmètre figé, nouvelles extensions exclues',integrity:'LOG_COUNTS_RECONCILED_NOT_SOURCE_REPLAY'};
 }
 return {schema:'cj-operator-control-center-v1',source:'OPERATOR_IMPORTED_RENDER_LOGS',generatedAt:new Date(now).toISOString(),observedAt:foremanObservedAt,freshness:freshness(foremanObservedAt,now),reportSha256,queues,resources:{status:p.status,cpuRatio:p.cpuRatio,memoryRatio:p.memoryRatio,dbBytes:s.dbBytes,budgetBytes:s.configuredBudgetBytes,storageWarning:s.warning},budget:{dailyReserved:b.dailyReserved,dailyLimit:b.dailyLimit,monthlyReservedMicros:b.monthlyReservedMicros,monthlyBudgetMicros:b.monthlyBudgetMicros,availableReservations:b.availableReservations,status:b.status},audit:auditView,noTrading:true,live:false};
}
const pct=(n,d)=>d>0?(100*n/d).toFixed(2)+' %':'—';
const fmt=n=>int(n)?n.toLocaleString('fr-CA'):'—';
const ratio=n=>n===null?'—':(n*100).toFixed(2)+' %';
const card=(label,value,detail='')=>'<article><small>'+esc(label)+'</small><strong>'+esc(value)+'</strong><p>'+esc(detail)+'</p></article>';
export function renderOperatorHtml(snapshot){
 need(snapshot?.schema==='cj-operator-control-center-v1'&&snapshot.live===false&&snapshot.noTrading===true,'OPERATOR_SCHEMA');
 const a=snapshot.audit,r=snapshot.resources,b=snapshot.budget;
 const rows=snapshot.queues.map(q=>'<tr><td>'+esc(q.title)+'</td><td>'+esc(q.present?(q.enabled?'Activée':'Désactivée'):'Indisponible')+'</td><td>'+esc(q.present?fmt(q.complete)+' / '+fmt(q.total):'—')+'</td><td>'+esc(q.present?pct(q.complete,q.total):'—')+'</td><td>'+esc(q.present?fmt(q.pending)+' / '+fmt(q.retry)+' / '+fmt(q.blocked):'—')+'</td><td>'+esc(q.verifiedBars!==undefined?fmt(q.verifiedBars)+' / '+fmt(q.targetBars):'—')+'</td></tr>').join('');
 return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; style-src &apos;unsafe-inline&apos;; base-uri &apos;none&apos;; form-action &apos;none&apos;"><title>CryptoJuju · Atelier</title><style>:root{color-scheme:dark;font:16px system-ui;background:#08120e;color:#eaf7ef}*{box-sizing:border-box}body{max-width:1120px;margin:auto;padding:24px 16px}h1{font-size:clamp(1.6rem,5vw,2.5rem);margin:.4em 0}h2{font-size:1.15rem}small,p,footer{color:#a6bfb1}p{line-height:1.5}section{margin:24px 0}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}article,.panel{border:1px solid #294a35;background:#11251a;border-radius:14px;padding:16px}strong{display:block;font-size:1.45rem;color:#9af2b4;margin:8px 0}.notice{border:1px solid #b78c46;padding:12px;border-radius:12px;color:#ffe0a7}.scroll{overflow:auto}table{width:100%;border-collapse:collapse;font-size:.9rem}th,td{text-align:left;padding:12px;border-bottom:1px solid #294a35;white-space:nowrap}footer{overflow-wrap:anywhere;font-size:.8rem}</style></head><body><header><small>CRYPTOJUJU CHARTS · CENTRE DE CONTRÔLE</small><h1>Atelier de recherche</h1><div class="notice">Photographie importée — pas un moniteur en direct. '+esc(snapshot.freshness==='STALE'?'Observation ancienne.':'Observation récente au moment de la génération.')+'</div><p>Observation : '+esc(snapshot.observedAt)+' · Génération : '+esc(snapshot.generatedAt)+'</p></header><section><h2>Audit historique</h2><p>'+esc(a?'Observation : '+a.observedAt+' · '+a.freshness+' · '+a.scope:'Aucun rapport audit fourni')+'</p><div class="grid">'+(a?card('Unités vérifiées',fmt(a.verified)+' / '+fmt(a.total),pct(a.verified,a.total))+card('Chandelles vérifiées',fmt(a.verifiedBars))+card('Restantes / à réviser',fmt(a.pending)+' / '+fmt(a.review)):card('Audit','Indisponible'))+'</div></section><section><h2>Files de travail existantes</h2><div class="panel scroll"><table><thead><tr><th>File</th><th>Configuration observée</th><th>Complétés</th><th>Progression</th><th>Attente / retry / blocage</th><th>Chandelles</th></tr></thead><tbody>'+rows+'</tbody></table></div></section><section><h2>Ressources et budget</h2><div class="grid">'+card('CPU / RAM',ratio(r.cpuRatio)+' / '+ratio(r.memoryRatio),r.status)+card('Base logique',(r.dbBytes/1e9).toFixed(2)+' Go',pct(r.dbBytes,r.budgetBytes)+(r.storageWarning?' · Alerte':' · Sans alerte'))+card('Réservations IA',fmt(b.dailyReserved)+' / '+fmt(b.dailyLimit),b.status)+card('Budget mensuel réservé',(b.monthlyReservedMicros/1e6).toFixed(2)+' USD',b.monthlyBudgetMicros===null?'Non configuré':'Plafond '+(b.monthlyBudgetMicros/1e6).toFixed(2)+' USD; pas une dépense réelle')+'</div></section><footer>SHA256 observation : '+esc(snapshot.reportSha256)+'<p>Intégrité du rapport contre son SHA, provenance déclarée par l’opérateur. Aucune donnée de signal, clé, commande ou ordre de trading. Les files ne prouvent pas que chaque agent est actif à cet instant.</p></footer></body></html>';
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [input,output]=process.argv.slice(2);
 try{
  need(input&&output&&process.argv.length===4,'USAGE_INPUT_JSON_OUTPUT_HTML');
  const raw=await readFile(input);need(raw.length<=100000,'INPUT_TOO_LARGE');
  const html=renderOperatorHtml(operatorSnapshot(JSON.parse(raw)));
  await writeFile(output,html,{flag:'wx',mode:0o600});
  console.log('CJ_OPERATOR_SNAPSHOT_CREATED');
 }catch(e){console.error(/^[A-Z0-9_]+$/.test(e.message)?e.message:'OPERATOR_SNAPSHOT_FAILED');process.exitCode=2;}
}
