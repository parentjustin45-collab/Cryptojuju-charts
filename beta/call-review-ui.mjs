import {VERSION,INDICATORS,validateReview,selectedCandle} from './call-review-contract.mjs';
const KEY='cryptojuju.beta.call-review.drafts.v1',SENT='cryptojuju.beta.call-review.confirmed.v1';
const readSent=()=>{const a=JSON.parse(localStorage.getItem(SENT)||'[]');if(!Array.isArray(a)||a.length>1000)throw Error('RECEIPT_STORAGE_INVALID');return a};
const make=(tag,text)=>{const e=document.createElement(tag);if(text)e.textContent=text;return e};
const read=()=>{const a=JSON.parse(localStorage.getItem(KEY)||'[]');if(!Array.isArray(a)||a.length>100)throw Error('DRAFT_STORAGE_INVALID');return a};
export function initCallReview(cards,buildSha256){
 const style=make('style');style.textContent='.cjReviewButton{flex-shrink:0}.cjReviewDialog{position:fixed;z-index:600;left:50%;top:50%;transform:translate(-50%,-50%);width:min(440px,calc(100vw - 20px));max-height:85dvh;overflow:auto;padding:14px;border:1px solid #29583c;background:#07110b;color:#dceade;border-radius:12px;box-sizing:border-box}.cjReviewDialog label{display:block;margin:8px 0}.cjReviewDialog select,.cjReviewDialog textarea{display:block;width:100%;box-sizing:border-box;min-height:36px}.cjReviewDialog button{margin:4px 4px 4px 0;min-height:36px}.cjReviewDialog p{font-size:12px;line-height:1.4}.cjReviewPick{position:fixed;z-index:600;top:8px;left:50%;transform:translateX(-50%);width:min(520px,calc(100vw - 20px));box-sizing:border-box;background:#092416;color:#ecfff0;padding:8px;border:1px solid #39ff88;border-radius:8px;font-size:12px;line-height:1.3}.cjReviewPick span{display:block;margin-bottom:5px}.cjReviewPick select{max-width:100%;min-height:34px;flex:1 1 135px;min-width:0}.cjReviewPickControls{display:flex;align-items:center;gap:5px;flex-wrap:wrap}.cjReviewPick button{min-height:34px;padding:4px 7px}.cjReviewDialog textarea{color:#dceade;background:#0c1810;border:1px solid #29583c;border-radius:6px}.cjReviewDialog h3{margin:0 0 8px}.cjReviewDialog label{margin:6px 0}.cjReviewDialog[hidden],.cjReviewPick[hidden]{display:none}';document.head.append(style);
 const d=make('section'),pick=make('div');d.className='cjReviewDialog';d.hidden=true;d.setAttribute('role','dialog');d.setAttribute('aria-label','Évaluation des calls');pick.className='cjReviewPick';pick.hidden=true;document.body.append(d,pick);
 let panel=null,scope=null,original=null,desired=null,picking=null,dock='top';
 // Default to the viewport top, never overlay the chart's time axis.
 function positionPicker(){
  if(pick.hidden||!panel)return;
  const chart=panel.el.querySelector('.chart')?.getBoundingClientRect();
  const viewportHeight=window.visualViewport?.height||window.innerHeight;
  const maxTop=Math.max(8,Math.min(viewportHeight,chart?.bottom??viewportHeight)-44-pick.offsetHeight);
  pick.style.top=(dock==='bottom'?maxTop:8)+'px';
  dockButton.textContent=dock==='top'?'↓ Déplacer':'↑ Déplacer';
 }
 window.addEventListener('resize',positionPicker);window.visualViewport?.addEventListener('resize',positionPicker);
 const title=make('h3','🎯 Évaluation des calls'),scopeText=make('p'),note=make('p','Chaque correction est sauvegardée localement avant envoi. Les reçus PostgreSQL confirment la réception, pas la validation par un agent. Évite les informations personnelles.');d.append(title,scopeText,note);
 // Only the review window moves: candle picker and review payload are unchanged.
 const desktop=window.matchMedia('(min-width: 760px)');
 let placement='right',freePosition=null,drag=null;
 const header=make('div');header.className='cjReviewHeader';header.append(title);
 const positions=make('div');positions.className='cjReviewPositions';positions.setAttribute('aria-label','Position de la fenêtre');
 const positionButton=(label,mode)=>{const b=make('button',label);b.type='button';b.setAttribute('aria-label','Fenêtre '+label.toLowerCase());b.addEventListener('click',()=>{placement=mode;freePosition=null;placeDialog()});return b;};
 positions.append(positionButton('Gauche','left'),positionButton('Centre','center'),positionButton('Droite','right'));header.append(positions);d.prepend(header);
 style.textContent+='.cjReviewHeader h3{margin:0 0 6px}.cjReviewPositions{display:none}@media(min-width:760px){.cjReviewHeader h3{cursor:grab;touch-action:none;user-select:none}.cjReviewHeader h3:active{cursor:grabbing}.cjReviewPositions{display:flex;gap:5px;flex-wrap:wrap}.cjReviewPositions button{font-size:12px;min-height:30px}}';
 function placeDialog(){
  if(d.hidden)return;
  if(!desktop.matches){d.style.left='';d.style.top='';d.style.transform='';return;}
  const maxX=Math.max(10,innerWidth-d.offsetWidth-10),maxY=Math.max(10,innerHeight-d.offsetHeight-10);
  let x=placement==='left'?10:placement==='center'?(innerWidth-d.offsetWidth)/2:maxX;
  let y=placement==='center'?(innerHeight-d.offsetHeight)/2:64;
  if(placement==='free'&&freePosition){x=freePosition.x;y=freePosition.y;}
  d.style.transform='none';d.style.left=Math.max(10,Math.min(maxX,x))+'px';d.style.top=Math.max(10,Math.min(maxY,y))+'px';
 }
 title.addEventListener('pointerdown',e=>{
  if(!desktop.matches||e.button!==0||!e.isPrimary)return;
  const r=d.getBoundingClientRect();drag={id:e.pointerId,dx:e.clientX-r.left,dy:e.clientY-r.top};title.setPointerCapture(e.pointerId);e.preventDefault();
 });
 title.addEventListener('pointermove',e=>{if(drag?.id!==e.pointerId)return;placement='free';freePosition={x:e.clientX-drag.dx,y:e.clientY-drag.dy};placeDialog();});
 const endDrag=e=>{if(drag?.id===e.pointerId)drag=null;};
 for(const event of ['pointerup','pointercancel','lostpointercapture'])title.addEventListener(event,endDrag);
 window.addEventListener('resize',placeDialog);desktop.addEventListener('change',placeDialog);
 if(typeof ResizeObserver==='function')new ResizeObserver(placeDialog).observe(d);

 function select(label,values){const l=make('label',label),s=make('select');s.setAttribute('aria-label',label);for(const [v,n] of values){const op=make('option',n);op.value=v;s.append(op)}l.append(s);d.append(l);return s;}
 const indicator=select('Indicateur',Object.entries(INDICATORS)),direction=select('Direction',[['LONG','LONG / haussier'],['SHORT','SHORT / baissier']]),rating=select('Évaluation',[['excellent','Excellent'],['early','Trop tôt'],['late','Trop tard'],['wrong','Mauvais call'],['move','Déplacer le call'],['missing','Call manquant']]);
 const times=make('p'),msg=make('p');msg.setAttribute('role','status');
 const button=(label,fn)=>{const x=make('button',label);x.type='button';x.addEventListener('click',fn);return x};
 const timeLabel=b=>b?new Date(b.time*1000).toLocaleString('fr-CA',{timeZone:'America/Toronto'}):'Non choisie';
 const current=()=>panel&&!panel.cjSuspended&&!panel.cjLoading&&scope.symbol===panel.el.querySelector('.sym').value&&scope.timeframe===panel.interval&&scope.loadToken===panel.loadToken;
 function update(){times.textContent='Original : '+timeLabel(original)+' | Souhaité : '+timeLabel(desired);originalButton.disabled=rating.value==='missing';desiredButton.disabled=!['early','late','move','missing'].includes(rating.value);}
 function acceptTime(time){
  try{if(!current())throw Error('Marché changé');const b=selectedCandle(panel,time);if(picking==='original')original=b;else desired=b;msg.textContent='Chandelle sélectionnée.';}catch(e){msg.textContent='Sélection refusée : '+e.message;}
  picking=null;pick.hidden=true;d.hidden=false;update();placeDialog();
 }
 function choose(kind){if(!current()){msg.textContent='Marché changé. Ouvre une nouvelle évaluation.';return;}picking=kind;panel.el.querySelector('.drawer')?.classList.remove('open');d.hidden=true;pick.hidden=false;pick.firstChild.textContent=kind==='original'?'Call original : touche la bougie ou choisis son heure.':'Call souhaité : touche la bougie ou choisis son heure.';
  pickSelect.replaceChildren();const prompt=make('option','Choisir une heure');prompt.value='';pickSelect.append(prompt);
  for(const b of panel.data.slice().reverse()){try{const valid=selectedCandle(panel,b.time);const op=make('option',timeLabel(valid));op.value=String(valid.time);pickSelect.append(op)}catch{}}
  positionPicker();
 }
 const originalButton=button('Choisir original',()=>choose('original')),desiredButton=button('Choisir souhaité',()=>choose('desired'));d.append(originalButton,desiredButton,times);
 const label=make('label','Commentaire (facultatif)'),comment=make('textarea');comment.maxLength=500;label.append(comment);d.append(label);
 const output=make('textarea');output.readOnly=true;output.hidden=true;output.rows=5;output.setAttribute('aria-label','Export JSON des brouillons');
 let syncing=false;
 const counts=()=>{try{note.textContent=read().length+' en attente • '+readSent().length+' reçues par PostgreSQL (sur cet appareil). Évite les informations personnelles.';}catch{note.textContent='Stockage local illisible : exporte ou sauvegarde avant toute intervention.';}};
 async function sync(records){
  if(syncing)return;syncing=true;syncButton.disabled=true;saveButton.disabled=true;
  let sent=0,failed=0;
  try{
   for(const raw of records.slice(0,30)){
    try{
     const record=validateReview(raw),canonical=JSON.stringify(record),bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical)),hash=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
     const reply=await fetch('/api/beta/call-review',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:canonical,signal:AbortSignal.timeout(12000)});
     if(!reply.ok)throw Error('HTTP '+reply.status);
     const receipt=await reply.json();
     if(receipt.stored!==true||receipt.id!==record.id||receipt.payloadSha256!==hash||!['PENDING_REVIEW','VERIFIED','REJECTED'].includes(receipt.status))throw Error('RECEIPT_INVALID');
     // Preserve a local copy and receipt first. Never remove an unconfirmed draft.
     const archive=readSent(),existing=archive.find(x=>x.record?.id===record.id);
     if(existing&&JSON.stringify(existing.record)!==canonical)throw Error('LOCAL_CONFLICT');
     if(!existing){if(archive.length>=1000)throw Error('LOCAL_ARCHIVE_LIMIT');archive.push({record,receipt});localStorage.setItem(SENT,JSON.stringify(archive));}
     const pending=read();localStorage.setItem(KEY,JSON.stringify(pending.filter(x=>x.id!==record.id||JSON.stringify(validateReview(x))!==canonical)));sent++;
    }catch(e){failed++;msg.textContent='Non confirmé : '+e.message+'. Brouillon conservé.';if(/HTTP (429|503|502)|Timeout|fetch/i.test(e.message))break;}
   }
   msg.textContent=sent+' correction(s) reçue(s) par PostgreSQL. '+read().length+' en attente'+(failed?' — réessaie les brouillons non confirmés.':'.');
  }catch(e){msg.textContent='Synchronisation interrompue : '+e.message+'. Brouillons conservés.';}
  finally{syncing=false;syncButton.disabled=false;saveButton.disabled=false;counts();}
 }
 const saveButton=button('Enregistrer brouillon',()=>{try{
  if(!current())throw Error('Marché changé — recommence');
  const record=validateReview({protocol:VERSION,id:crypto.randomUUID(),buildSha256,exchange:'BITUNIX',symbol:scope.symbol,timeframe:scope.timeframe,indicator:indicator.value,indicatorVersion:INDICATORS[indicator.value],direction:direction.value,rating:rating.value,original,desired,createdAt:Date.now(),comment:comment.value});
  const list=read();if(list.length>=100)throw Error('Limite de 100 brouillons — synchronise ou exporte avant de continuer');
  list.push(record);localStorage.setItem(KEY,JSON.stringify(list));msg.textContent='Brouillon enregistré localement. Transmission en cours…';original=desired=null;comment.value='';update();counts();void sync([record]);
 }catch(e){msg.textContent='Non enregistré : '+e.message;}});
 const syncButton=button('Synchroniser les brouillons',()=>{try{void sync(read());}catch(e){msg.textContent=e.message;}});
 d.append(saveButton,syncButton,button('Afficher export JSON',()=>{try{output.value=JSON.stringify([...readSent().map(x=>x.record),...read()],null,2);output.hidden=false;output.focus();output.select();}catch(e){msg.textContent=e.message}}),button('Fermer',()=>{d.hidden=true;pick.hidden=true;picking=null;}),msg,output);

 rating.onchange=()=>{if(rating.value==='missing')original=null;if(!['early','late','move','missing'].includes(rating.value))desired=null;update()};
 const pickSelect=make('select');pickSelect.setAttribute('aria-label','Heure de la chandelle fermée');pickSelect.style.maxWidth='100%';pickSelect.addEventListener('change',()=>{if(pickSelect.value&&picking)acceptTime(Number(pickSelect.value))});
 const dockButton=button('↓ Déplacer',()=>{dock=dock==='top'?'bottom':'top';positionPicker()});dockButton.setAttribute('aria-label','Déplacer le sélecteur');
 const pickControls=make('div');pickControls.className='cjReviewPickControls';pickControls.append(pickSelect,dockButton,button('Annuler',()=>{picking=null;pick.hidden=true;d.hidden=false;placeDialog()}));pick.append(make('span'),pickControls);
 for(const o of cards){
  const trigger=button('🎯',()=>{panel=o;scope={symbol:o.el.querySelector('.sym').value,timeframe:o.interval,loadToken:o.loadToken};original=desired=null;comment.value='';msg.textContent='';output.hidden=true;scopeText.textContent=scope.symbol+' • '+scope.timeframe+' • Bitunix';d.hidden=false;update();counts();placeDialog();});
  trigger.className='cjReviewButton';trigger.title='Évaluer un call';trigger.setAttribute('aria-label','Évaluer un call');o.el.querySelector('.toolbar').append(trigger);
  o.ch.subscribeClick(p=>{if(picking&&panel===o&&typeof p.time==='number')acceptTime(p.time);});
 }
}
