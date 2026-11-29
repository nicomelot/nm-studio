// Compare ETS evidence with drafts; import prepares configuration, never HA entities.
function recoveryReport(data, drafts){
 const supported=new Set(['light','dimmer','cover','climate']);
 const commands=new Set(drafts.map(w=>w.fields?.command).filter(Boolean));
 const referenced=new Set(drafts.flatMap(w=>Object.values(w.fields||{})).filter(Boolean));
 const addresses=new Map((data?.addresses||[]).map(a=>[a.address,a]));
 const groups=new Map();
 for(const s of data?.suggestions||[]){
  if(!supported.has(s.kind)||!s.command||commands.has(s.command))continue;
  if(!groups.has(s.command))groups.set(s.command,[]);
  groups.get(s.command).push(s);
 }
 const missing=[];
 for(const [command,list] of groups){
  const signatures=new Set(list.map(s=>JSON.stringify([s.kind,s.command_mode||'toggle',...['feedback','relative','stop','brightness','brightness_feedback','position','position_command','position_feedback','temperature','target_temperature_state','heat_cool','heat_cool_state','operation_mode','operation_mode_state'].map(k=>s[k]||'')])));
  const s=list[0],a=addresses.get(command);
  missing.push({...s,command,linked:!!a?.linked,ambiguous:signatures.size>1,
   shared:referenced.has(command)});
 }
 const covered=new Set([...referenced,...groups.keys()]);
 // Feedback and auxiliary addresses belonging to a missing suggestion are not extra functions.
 for(const list of groups.values())for(const s of list)for(const value of Object.values(s))
  if(typeof value==='string'&&addresses.has(value))covered.add(value);
 return {missing,other:[...addresses.values()].filter(a=>!covered.has(a.address)),
  stale:drafts.filter(w=>w.fields?.command&&!addresses.has(w.fields.command))};
}

function addRecoveredWidget(command, kind, automatic=true){
 if(!etsData||!widgetFields[kind])return false;
 if(widgetDrafts.some(w=>w.fields.command===command))return false;
 const address=etsData.addresses.find(a=>a.address===command);
 if(!address)return false;
 const report=recoveryReport(etsData,widgetDrafts);
 const candidate=automatic?report.missing.find(s=>s.command===command):null;
 if(automatic&&(!candidate||candidate.kind!==kind||candidate.ambiguous||candidate.shared||!candidate.linked))return false;
 const fields={command};
 if(candidate)for(const [key] of widgetFields[kind]){
  if(key==='command')continue;
  if(kind==='cover'&&key==='feedback')continue;
  if(candidate.command_mode==='off_only'&&key==='feedback')continue;
  fields[key]=linkedGA(candidate[key])||'';
 }
 const match=(etsData.room_matches||[]).find(m=>m.command===command);
 const room=resolveRoomAlias(match?.room||'Da assegnare');
 const known=structureRooms(false);
 widgetDrafts.push(newWidget(kind,candidate?.name||address.name||command,fields,
  automatic?'Riconosciuta da ETS · '+(candidate.reason||'verifica comando e feedback'):'Aggiunta manuale da indirizzo ETS · verifica funzione e DPT',
  known.includes(room)?room:'Da assegnare','',true,candidate?.command_mode||'toggle'));
 widgetDirty=true;
 return true;
}

function recoverableUpgrades(data,drafts){
 return drafts.flatMap((w,index)=>{
  const found=(data?.suggestions||[]).filter(s=>s.command===w.fields.command&&s.kind==='dimmer');
  const all=(data?.suggestions||[]).filter(s=>s.command===w.fields.command);
  const linked=ga=>(data?.addresses||[]).some(a=>a.address===ga&&a.linked);
  return w.kind==='light'&&w.command_mode!=='off_only'&&all.length===1&&found.length===1&&linked(found[0].command)&&linked(found[0].brightness)?[{index,candidate:found[0]}]:[];
 });
}
function upgradeRecoveredDimmer(index){
 const upgrade=recoverableUpgrades(etsData,widgetDrafts).find(u=>u.index===index);
 if(!upgrade)return false;
 const w=widgetDrafts[index],s=upgrade.candidate;
 // Keep existing names, rooms, entity links and installer overrides.
 for(const [key] of widgetFields.dimmer)if(!w.fields[key]&&linkedGA(s[key]))w.fields[key]=s[key];
 w.kind='dimmer';w.source='Dimmer riconosciuto da ETS; verificare le capacità della eventuale entità HA già collegata';
 widgetDirty=true;return true;
}
function reconcileRecognizedFunctions(){
 let upgraded=0,added=0;
 for(const u of recoverableUpgrades(etsData,widgetDrafts))if(upgradeRecoveredDimmer(u.index))upgraded++;
 for(const w of widgetDrafts){
  if(w.command_mode==='off_only')continue;
  const found=(etsData?.suggestions||[]).filter(s=>s.command===w.fields.command);
  if(found.length!==1||found[0].kind!==w.kind)continue;
  for(const [key] of widgetFields[w.kind]||[]){
   if(w.kind==='cover'&&['feedback','position'].includes(key))continue;
   if(!w.fields[key]&&linkedGA(found[0][key])){w.fields[key]=found[0][key];widgetDirty=true;}
  }
 }
 for(const s of recoveryReport(etsData,widgetDrafts).missing)
  if(addRecoveredWidget(s.command,s.kind))added++;
 return {added,upgraded};
}
function renderKeepingScroll(){
 const top=window.scrollY,left=window.scrollX;
 render();window.scrollTo({top,left,behavior:'instant'});
}
function recoveryPanel(){
 if(!etsData)return '';
 const report=recoveryReport(etsData,widgetDrafts);
 const row=(s,manual=false)=>`<div class="row recovery-row" data-search="${escapeHTML((s.name+' '+(s.command||s.address)).toLowerCase())}" style="margin:8px 0"><div class="grow"><b>${escapeHTML(s.name)}</b><p class="small muted">${escapeHTML(s.command||s.address)} · ${escapeHTML(s.kind||s.dpt||'Tipo da verificare')}${!s.linked?' · Nessun collegamento ETS rilevato':''}${s.shared?' · Indirizzo già usato in un altro campo':''}${s.ambiguous?' · Proposte discordanti':''}</p></div>${!manual&&!s.ambiguous&&!s.shared&&s.linked?`<button data-recover="${escapeHTML(s.command)}" data-kind="${s.kind}">Aggiungi ${escapeHTML(s.name)} alle funzioni</button>`:`<select class="recovery-kind" aria-label="Tipo funzione per ${escapeHTML(s.name)}" style="max-width:180px"><option value="">Scegli tipo…</option><option value="light">Luce</option><option value="dimmer">Dimmer</option><option value="cover">Tapparella</option><option value="climate">Termostato</option></select><button data-recover-manual="${escapeHTML(s.command||s.address)}">Prepara manualmente</button>`}</div>`;
 return `<section class="card" id="recovery-panel"><div class="workspace-label">Confronto con il progetto ETS aperto</div><h2>Riconoscimento automatico</h2><p>${widgetDrafts.length} funzioni nel riepilogo · ${report.missing.length} proposte da verificare · ${report.other.length} altri indirizzi da esaminare. Gli indirizzi possono essere comandi, feedback o funzioni ausiliarie: non corrispondono necessariamente a dispositivi mancanti.</p><input id="recovery-search" placeholder="Cerca L5, nome o indirizzo di gruppo" aria-label="Cerca funzioni mancanti"><div style="max-height:360px;overflow:auto">${report.missing.map(s=>row(s)).join('')||'<p>Le funzioni riconosciute sono già inserite nel riepilogo.</p>'}<details><summary>Avanzato: indirizzi non classificati (${report.other.length})</summary>${report.other.map(a=>row(a,true)).join('')}</details></div>${report.stale.length?`<p class="warning">${report.stale.length} widget hanno un comando assente dal progetto importato: ${report.stale.map(w=>escapeHTML(w.name+' ('+w.fields.command+')')).join(', ')}. Sono stati conservati: verifica prima di modificarli.</p>`:''}<p class="small muted">Le funzioni vengono inserite nella bozza senza creare entità HA. Controlla il riepilogo, poi salva e continua. Le associazioni esistenti vengono conservate.</p><p id="recovery-status" aria-live="polite"></p></section>`;
}

function wireRecovery(){
 if(!$('recovery-panel'))return;
 const upgrades=recoverableUpgrades(etsData,widgetDrafts);
 if(upgrades.length){
  $('recovery-panel').insertAdjacentHTML('afterbegin',`<div class="card"><h3>Dimmer riconosciuti nelle luci salvate</h3>${upgrades.map(u=>`<p>${escapeHTML(widgetDrafts[u.index].name)} <button data-upgrade-dimmer="${u.index}">Completa come dimmer</button></p>`).join('')}<p>Conserva nomi, stanze e associazioni. Una entità HA già creata va aggiornata separatamente.</p></div>`);
  document.querySelectorAll('[data-upgrade-dimmer]').forEach(b=>b.onclick=()=>{if(upgradeRecoveredDimmer(Number(b.dataset.upgradeDimmer)))render();});
 }
 $('recovery-search').oninput=e=>document.querySelectorAll('.recovery-row').forEach(row=>{
  row.hidden=!row.dataset.search.includes(e.target.value.trim().toLowerCase());row.style.display=row.hidden?'none':'';
  if(e.target.value&&row.closest('details'))row.closest('details').open=true;
 });
 document.querySelectorAll('[data-recover]').forEach(b=>b.onclick=()=>{
  if(addRecoveredWidget(b.dataset.recover,b.dataset.kind)){renderKeepingScroll();message('Aggiunta '+widgetDrafts[widgetDrafts.length-1].name+'. Scegli la stanza, poi premi Salva e continua.');}
 });
 document.querySelectorAll('[data-recover-manual]').forEach(b=>b.onclick=()=>{
  const kind=b.closest('.recovery-row').querySelector('.recovery-kind').value;
  if(!kind){$('recovery-status').textContent='Scegli il tipo di funzione da preparare.';return;}
  if(addRecoveredWidget(b.dataset.recoverManual,kind,false)){renderKeepingScroll();message('Aggiunta manualmente '+widgetDrafts[widgetDrafts.length-1].name+'. Verifica la funzione: un comando generale non è una singola luce.');}
 });
}

function realFlowBar(){
 const steps=[['ets','1 · Importa ETS'],['widgets','2 · Controlla'],['matches','3 · Associa HA'],['real','Collaudo KNX']];
 return `<section class="card"><b>Percorso impianto reale</b><div class="bar" style="margin-top:12px">${steps.map(([p,label])=>`<button data-real-flow="${p}" ${p===page?'class="primary" aria-current="step"':''}>${label}</button>`).join('')}</div><p class="small muted">Controlla le proposte, salva e installa. Poi <a href="./?generate=overview">Genera Panoramica Home Assistant →</a>. Le opzioni avanzate rimangono disponibili.</p></section>`;
}


// Readiness of the configuration, independent of the HA entity creation step.
function widgetFlowIssues(drafts){
 const issues=[],commands=new Set();
 if(!drafts.length)return [{index:0,message:"Aggiungi almeno una funzione prima di continuare."}];
 drafts.forEach((w,index)=>{
  const label=w.name?.trim()||'Funzione '+(index+1);
  const add=reason=>issues.push({index,message:label+': '+reason});
  if(!w.name?.trim())add('inserisci un nome.');
  if(!w.room?.trim()||w.room==='Da assegnare')add('scegli una stanza.');
  for(const [key,label,,required] of widgetFields[w.kind]||[])if(required&&!w.fields?.[key])add('completa '+label+'.');
  if(w.fields?.command){if(commands.has(w.fields.command))add('comando già usato da un’altra funzione: verifica il duplicato.');commands.add(w.fields.command);}
 });
 return issues;
}
function focusWidget(index){
 const row=document.querySelector('.widget-proposal[data-index="'+index+'"]');
 if(!row)return;
 row.scrollIntoView({behavior:'smooth',block:'center'});
 row.querySelector('.widget-room')?.focus({preventScroll:true});
}
function wireClearWidgetFlow(){
 if(!etsData||!$('widget-save-next'))return;
 const content=$('content');
 const style=document.createElement('style');
 style.textContent='.widget-flow-actions{position:sticky;bottom:12px;z-index:20;background:#14243c;border:2px solid #759aff;border-radius:14px;padding:14px;box-shadow:0 4px 24px #0008;display:flex;flex-wrap:wrap;gap:12px;align-items:center}.widget-flow-actions p{flex:1 1 240px;margin:0}.widget-flow-actions button{min-height:46px}.widget-proposal{scroll-margin:100px}.widget-proposal details{margin-top:12px}.widget-proposal summary{cursor:pointer;padding:12px;background:#192d49;border-radius:8px}';
 content.append(style);
 const controls=$('widget-export').closest('.card');
 const tools=document.createElement('details');tools.innerHTML='<summary>Aggiunta manuale e strumenti avanzati</summary><p class="small">Per funzioni già riconosciute usa i pulsanti Aggiungi nel confronto ETS. Qui puoi preparare funzioni personalizzate.</p>';
 controls.prepend(tools);
 tools.append($('widget-export')); // Keep widget creation visible outside advanced tools.
 $('widget-export').classList.remove('primary');
 const bulk=$('widget-bulk-room')?.closest('.card');if(bulk)tools.append(bulk);
 document.querySelectorAll('.widget-proposal').forEach(row=>{
  const details=document.createElement('details');details.innerHTML='<summary>Verifica indirizzi KNX e anteprima</summary>';
  row.append(details);
  for(const selector of ['.widget-preview','.grid','.widget-status']){const el=row.querySelector(selector);if(el)details.append(el);}
 });
 const actions=document.createElement('section');actions.className='widget-flow-actions';
 actions.innerHTML='<p id="widget-flow-status" role="status" aria-live="polite"></p><button id="widget-flow-back">Indietro: riepilogo</button>';
 content.append(actions);
 const save=$('widget-save'),next=$('widget-save-next');
 save.classList.remove('primary');save.textContent='Salva bozza';
 next.classList.add('primary');next.textContent='Salva e continua alla creazione';
 next.onclick=async()=>{if(await save.onclick()===true)setPage('real');};
 actions.append(save,next);
 const associate=document.createElement('button');associate.textContent='Usa entità già esistenti';associate.onclick=async()=>{if(await save.onclick()===true)setPage('matches');};tools.append(associate);
 $('widget-flow-back').onclick=()=>setPage('live');
 function update(){
  const issues=widgetFlowIssues(widgetDrafts);
  $('widget-flow-status').textContent=(widgetDirty?'Modifiche da salvare. ':'Configurazione salvata. ')+widgetDrafts.length+' funzioni. '+(issues.length?issues[0].message+' Puoi continuare con le funzioni pronte e rifinire questa dopo.':'Pronto per creare le funzioni selezionate.');
 }
 content.addEventListener('input',update);content.addEventListener('change',update);update();
 const note=controls.querySelector('.warning');if(note)note.textContent='Controlla le funzioni riconosciute e continua alla creazione. Puoi completare le stanze e le funzioni incomplete in seguito. Nessuna entità HA viene creata in questo passaggio.';
}


function wireRealDashboardUpdate(){
 const section=document.createElement('section');section.className='card';
 section.innerHTML='<h3>Aggiorna la dashboard reale esistente</h3><p>Genera l’anteprima reale, poi confrontala con la dashboard di questo progetto. Le personalizzazioni manuali vengono conservate. Controlla il confronto prima di aggiornare.</p><div class="bar"><button id="real-update-preview">1 · Confronta dashboard esistente</button><button id="real-update-backup" disabled>Scarica copia precedente</button><button id="real-update-apply" class="primary" disabled>2 · Aggiorna con backup</button></div><p id="real-update-status" role="status" aria-live="polite">Nessun confronto eseguito.</p><details><summary>Confronta le configurazioni complete</summary><h4>Prima</h4><pre id="real-update-before" style="max-height:300px;overflow:auto"></pre><h4>Dopo</h4><pre id="real-update-after" style="max-height:300px;overflow:auto"></pre></details>';
 $('dash-status').before(section);
 let preview=null,busy=false;
 const status=$('real-update-status'),apply=$('real-update-apply'),compare=$('real-update-preview'),download=$('real-update-backup');
 const post=(path,body)=>api(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 function invalidate(){preview=null;apply.disabled=true;download.disabled=true;status.textContent='Anteprima cambiata: ripeti il confronto.';}
 $('dash-generate').addEventListener('click',invalidate);
 $('dash-publish-path').addEventListener('input',invalidate);
 $('dash-code').addEventListener('input',invalidate);
 compare.onclick=async()=>{
  if(busy)return;
  invalidate();
  if(!nmDashboardDraft){status.textContent='Premi prima Genera anteprima reale.';return;}
  if(widgetDirty||structureDirty){status.textContent='Salva prima le modifiche alle funzioni e alle stanze.';return;}
  if($('dash-code').value!==JSON.stringify(nmDashboardDraft.dashboard,null,2)){status.textContent='Rigenera l’anteprima: il JSON modificato non viene applicato automaticamente.';return;}
  busy=true;compare.disabled=true;
  try{
   preview=await post('dashboard/update-preview',{url_path:$('dash-publish-path').value.trim()});
   $('real-update-before').textContent=JSON.stringify(preview.previous_dashboard,null,2);
   $('real-update-after').textContent=JSON.stringify(preview.dashboard,null,2);
   status.textContent=preview.changed?preview.old_views+' viste attuali → '+preview.new_views+' viste nuove. '+preview.notice:'La dashboard è già aggiornata.';
   apply.disabled=!preview.changed;download.disabled=false;
  }catch(e){status.textContent='Confronto non riuscito: '+e.message;}finally{busy=false;compare.disabled=false;}
 };
 download.onclick=()=>{
  if(!preview)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(preview.previous_dashboard,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download=preview.url_path+'-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 apply.onclick=async()=>{
  if(busy||!preview||!preview.changed)return;
  if(!confirm('Aggiornare /'+preview.url_path+'? Applicheremo il risultato del confronto conservando le personalizzazioni manuali. Verrà salvato un backup completo prima della scrittura.'))return;
  busy=true;apply.disabled=true;compare.disabled=true;
  try{
   const result=await post('dashboard/update',{confirm:true,url_path:preview.url_path,expected_current:preview.expected_current,expected_fingerprint:preview.expected_fingerprint});
   status.textContent=result.unchanged?'Dashboard già aggiornata.':'Dashboard aggiornata e riletta. Backup: '+result.backup+'. Puoi scaricare la copia precedente con il pulsante qui sopra.';
   preview.changed=false;
  }catch(e){status.textContent=e.message+' Ripeti il confronto prima di un altro tentativo.';preview.changed=false;}
  finally{busy=false;compare.disabled=false;}
 };
}


let busNextCursor=null;
function wireBusFilters(){
 const row=document.createElement('div');row.className='bar';
 row.innerHTML='<label>Mittente KNX<input id="bus-source" placeholder="1.1.10"></label><label>Ricevuto da<input id="bus-start" type="datetime-local"></label><label>Ricevuto fino a<input id="bus-end" type="datetime-local"></label><button id="bus-search">Cerca eventi</button><button id="bus-next" disabled>Pagina successiva</button>';
 $('bus-status').before(row);busNextCursor=null;
 $('bus-search').onclick=()=>busAction('refresh');
 $('bus-next').onclick=()=>busAction('next');
 for(const id of ['bus-filter','bus-source','bus-start','bus-end'])$(id).addEventListener('input',()=>{busNextCursor=null;$('bus-next').disabled=true;});
}
function busQuery(action){
 const query=new URLSearchParams({ga:$('bus-filter').value.trim()});
 if($('bus-source'))query.set('source',$('bus-source').value.trim());
 for(const key of ['start','end'])if($('bus-'+key)?.value)query.set(key,new Date($('bus-'+key).value).toISOString());
 if(action==='next'&&busNextCursor)query.set('before',busNextCursor);
 return query.toString();
}


let functionSearch='';
function searchFunctionAddresses(data,query){
 const words=query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
 if(!words.length)return [];
 return (data?.addresses||[]).filter(a=>words.every(word=>(a.address+' '+a.name).toLocaleLowerCase().includes(word))).slice(0,30);
}
function offAddressCompatible(a){return !!a&&(!a.dpt||['DPST-1-1','DPT-1.001','1.001'].includes(a.dpt));}
function prepareOffButton(command){
 const a=etsData?.addresses?.find(a=>a.address===command);
 if(!offAddressCompatible(a))return false;
 const matches=widgetDrafts.filter(w=>w.fields.command===command);
 if(matches.length>1||matches.some(w=>w.kind!=='light'))return false;
 if(!matches.length){
  if(!addRecoveredWidget(command,'light',false))return false;
 }
 const w=widgetDrafts.find(w=>w.fields.command===command);
 w.command_mode='off_only';w.fields.feedback='';widgetDirty=true;
 return true;
}
function wireOffButtons(){
 if(!etsData)return;
 const panel=document.createElement('section');panel.className='card';
 panel.innerHTML='<h2>Cerca funzioni e aggiungi pulsanti</h2><label for="function-search">Nome, stanza o indirizzo di gruppo</label><input id="function-search" type="search" placeholder="Es. OFF, generale, 2/1/0"><p id="function-search-count" class="small muted" role="status"></p><div id="function-search-results" style="max-height:300px;overflow:auto"></div><p class="small muted">I pulsanti di solo spegnimento riutilizzano una funzione luce e inviano solo OFF dalla dashboard generata. L’entità HA sottostante resta disponibile nelle altre viste. Verifica che il GA sia un comando DPT 1.001.</p>';
 $('content').prepend(panel);
 $('function-search').value=functionSearch;
 function filter(){
  functionSearch=$('function-search').value;
  const query=functionSearch.trim().toLocaleLowerCase();let shown=0;
  document.querySelectorAll('.widget-proposal').forEach(row=>{
   const w=widgetDrafts[Number(row.dataset.index)];
   const text=[w.name,w.room,...Object.values(w.fields)].join(' ').toLocaleLowerCase();
   row.hidden=!query.split(/\s+/).every(part=>text.includes(part));if(!row.hidden)shown++;
  });
  $('function-search-count').textContent=shown+' funzioni visibili su '+widgetDrafts.length;
  const found=searchFunctionAddresses(etsData,functionSearch);
  $('function-search-results').innerHTML=found.map(a=>{
   const existing=widgetDrafts.filter(w=>w.fields.command===a.address);
   const allowed=offAddressCompatible(a)&&existing.length<=1&&existing.every(w=>w.kind==='light');
   const already=existing[0]?.command_mode==='off_only';
   return `<div class="row" style="padding:10px 0;border-bottom:1px solid #304963"><div class="grow"><b>${escapeHTML(a.name)}</b><div class="small muted">${escapeHTML(a.address)} · ${escapeHTML(a.dpt||'DPT da verificare')}</div></div><button data-off-ga="${escapeHTML(a.address)}" ${!allowed||already?'disabled':''}>${already?'Solo spegnimento configurato':!allowed?'Tipo da verificare':existing.length?'Usa come solo spegnimento':'+ Pulsante solo spegnimento'}</button></div>`;
  }).join('')||(query?'<p class="small muted">Nessun GA corrispondente nel progetto ETS.</p>':'');
  if(found.length===30)$('function-search-count').textContent+=' · primi 30 GA: affina la ricerca';
  document.querySelectorAll('[data-off-ga]').forEach(b=>b.onclick=()=>{
   if(prepareOffButton(b.dataset.offGa)){renderKeepingScroll();message('Pulsante preparato. Salva la configurazione e aggiorna la dashboard generata.');}
  });
 }
 $('function-search').oninput=filter;
 document.querySelectorAll('.widget-proposal').forEach(row=>{
  const w=widgetDrafts[Number(row.dataset.index)];
  if(w.kind==='light'){
   const selector=document.createElement('label');selector.className='small';
   selector.innerHTML='<span>Comportamento del comando</span><select class="widget-command-mode"><option value="toggle">Luce ON/OFF</option><option value="off_only">Pulsante solo spegnimento</option></select>';
   row.querySelector('.widget-name').after(selector);
   const input=selector.querySelector('select');input.value=w.command_mode||'toggle';
   input.onchange=()=>{w.command_mode=input.value;if(w.command_mode!=='off_only')w.group_members=[];if(w.command_mode==='off_only')w.fields.feedback='';widgetDirty=true;renderKeepingScroll();};
   if(w.command_mode==='off_only'){
    row.querySelector('.widget-ga[data-field="feedback"]').closest('label').hidden=true;
    row.querySelector('.widget-preview .smart-state').textContent='Spegni';
    row.querySelector('.widget-preview .smart-meta').textContent='Invia sempre OFF · nessuno stato aggregato';
   }
  }
  if(w.kind==='cover'){
   const selector=document.createElement('label');selector.className='small';
   selector.innerHTML='<span>Comportamento tapparella</span><select><option value="single">Singola tapparella</option><option value="group">Generale senza feedback proprio</option></select>';
   row.querySelector('.widget-name').after(selector);const input=selector.querySelector('select');input.value=w.collective?'group':'single';
   input.onchange=()=>{w.collective=input.value==='group';if(!w.collective)w.group_members=[];widgetDirty=true;renderKeepingScroll();};
  }
  if(w.collective||w.command_mode==='off_only'){
   const details=document.createElement('details');details.className='group-members';
   details.innerHTML='<summary>Membri per il riepilogo</summary><p class="small muted">Seleziona i singoli dispositivi. Il comando usa solo il GA generale; ogni membro mantiene il proprio feedback.</p><input type="search" placeholder="Cerca dispositivo o stanza" aria-label="Cerca membri"><div class="group-list" style="max-height:240px;overflow:auto"></div>';
   const linked=new Map(widgetDrafts.filter(x=>x.entity_id).map(x=>[x.entity_id,x]));
   const candidates=entities.filter(x=>x.entity_id!==w.entity_id&&(w.kind==='cover'?x.entity_id.startsWith('cover.'):/^(light|switch)\./.test(x.entity_id)));
   for(const id of w.group_members||[])if(!candidates.some(x=>x.entity_id===id))candidates.push({entity_id:id,name:id+' (non disponibile)'});
   const list=details.querySelector('.group-list');
   for(const entity of candidates){const other=linked.get(entity.entity_id);if(other?.collective||other?.command_mode==='off_only')continue;const label=document.createElement('label');label.className='small';label.style.display='flex';label.style.gap='8px';const input=document.createElement('input');input.type='checkbox';input.style.width='auto';input.value=entity.entity_id;input.checked=(w.group_members||[]).includes(entity.entity_id);const text=document.createElement('span');text.textContent=(other?.name||entity.name||entity.entity_id)+(other?.room?' · '+other.room:'');label.append(input,text);list.append(label);input.onchange=()=>{const members=[...list.querySelectorAll('input:checked')].map(x=>x.value);if(members.length>100){input.checked=false;message('Massimo 100 membri',true);return;}w.group_members=members;widgetDirty=true;};}
   details.querySelector('input[type=search]').oninput=e=>{for(const label of list.children)label.style.display=label.textContent.toLocaleLowerCase().includes(e.target.value.toLocaleLowerCase())?'flex':'none';};
   row.append(details);
  }
  row.querySelectorAll('.widget-ga').forEach(select=>{
   const options=[...select.options].map(o=>({value:o.value,text:o.textContent}));
   const search=document.createElement('input');search.type='search';search.placeholder='Cerca nome o GA…';search.setAttribute('aria-label','Filtra indirizzi di gruppo');search.style.marginTop='8px';
   select.before(search);search.oninput=e=>{
    e.stopPropagation();
    const selected=select.value,q=search.value.toLocaleLowerCase().trim();
    select.innerHTML=options.filter(o=>!o.value||o.value===selected||o.text.toLocaleLowerCase().includes(q)).map(o=>`<option value="${escapeHTML(o.value)}">${escapeHTML(o.text)}</option>`).join('');select.value=selected;
   };
  });
 });
 filter();
}


function knxPrerequisitePanel(){
 return `<section class="card" id="knx-prerequisite"><div class="workspace-label">Collegamento impianto</div><h2>KNX in Home Assistant</h2><p id="knx-prerequisite-status" role="status">Verifica della connessione in corso…</p><p class="small muted">L’integrazione ufficiale KNX è già inclusa in Home Assistant. Per il primo collegamento scegli l’interfaccia KNX/IP rilevata oppure inserisci IP e credenziali richiesti. L’importazione ETS può essere preparata anche prima del collegamento.</p><div class="bar"><a id="knx-prerequisite-setup" href="https://my.home-assistant.io/redirect/config_flow/?domain=knx" target="_blank" rel="noopener noreferrer">Configura KNX in Home Assistant</a><a href="/config/integrations/integration/knx" target="_blank" rel="noopener noreferrer">Gestisci connessione KNX</a><button id="knx-prerequisite-refresh">Ricontrolla connessione</button></div></section>`;
}
async function checkKnxPrerequisite(){
 const status=$('knx-prerequisite-status'),button=$('knx-prerequisite-refresh'),setup=$('knx-prerequisite-setup');
 if(!status||!button||!setup)return;
 button.disabled=true;setup.hidden=true;
 try{
  const result=await api('knx/panel-capability');
  if(result.available){status.textContent=result.connected?'KNX configurato e connesso: puoi procedere con il progetto.':'KNX configurato, ma non connesso. Apri Gestisci connessione KNX e verifica l’interfaccia.';}
  else{status.textContent=result.message+' Se non hai ancora configurato KNX, apri la configurazione guidata; altrimenti verifica connessione e autorizzazioni.';setup.hidden=false;}
 }catch(e){status.textContent='Verifica non riuscita: '+e.message+'. Controlla la connessione e riprova.';}
 finally{button.disabled=false;}
}
function wireKnxPrerequisite(){
 if(!$('knx-prerequisite-refresh'))return;
 $('knx-prerequisite-refresh').onclick=checkKnxPrerequisite;
 checkKnxPrerequisite();
}


function createWidgetRoom(widget, name, parentId, buildingName='') {
 name=name.trim();buildingName=buildingName.trim();
 if(!name||name.length>80||name.includes('/')||name==='Da assegnare')throw Error('Inserisci un nome stanza di 1–80 caratteri, senza /.');
 let parent=structureDraft.find(n=>n.id===parentId),pending=[];
 const newId=()=>{let i=1;while([...structureDraft,...pending].some(n=>n.id==='manual_room_'+i))i++;return 'manual_room_'+i;};
 if(!structureDraft.length){
  if(!buildingName||buildingName.length>80||buildingName.includes('/'))throw Error('Inserisci il nome dell’edificio (massimo 80 caratteri, senza /).');
  parent={id:newId(),parent:null,type:'building',name:buildingName,active:true,source:'manual'};pending.push(parent);
 }else if(!parent||!['building','floor'].includes(parent.type)||!structureAncestorsActive(parent.id))throw Error('Scegli un edificio o piano attivo.');
 const existing=structureDraft.find(n=>n.parent===parent.id&&n.name.toLocaleLowerCase()===name.toLocaleLowerCase());
 if(existing&&(existing.type!=='room'||!structureAncestorsActive(existing.id)))throw Error('Questo nome è già usato da un elemento diverso o nascosto.');
 if(!existing){
  if(structureDraft.length+pending.length+1>250||structureDraft.filter(n=>n.type==='room').length>=200)throw Error('Limite di stanze o elementi edificio raggiunto.');
  pending.push({id:newId(),parent:parent.id,type:'room',name,active:true,source:'manual'});
 }
 const room=existing||pending.at(-1),path=nodePath(room.id,[...structureDraft,...pending]);
 if(path.length>240)throw Error('Percorso stanza troppo lungo: abbrevia il nome.');
 structureDraft.push(...pending);widget.room=path;refreshEditableRooms();return path;
}
function assignManualWidgetGA(widget, field, value){
 const ga=value.trim();
 if(!/^(?:[0-9]|[12][0-9]|3[01])\/[0-7]\/(?:[0-9]|[1-9][0-9]|1[0-9]{2}|2[0-4][0-9]|25[0-5])$/.test(ga))throw Error('GA non valido. Usa principale 0–31 / intermedio 0–7 / gruppo 0–255, per esempio 1/2/3.');
 if(!widgetFields[widget.kind]?.some(f=>f[0]===field))throw Error('Campo widget non valido.');
 widget.fields[field]=ga;widgetDirty=true;return ga;
}
function revealWidgetEditor(index){
 functionSearch='';renderKeepingScroll();
 const row=document.querySelector(`.widget-proposal[data-index="${index}"]`);
 if(!row)return;row.hidden=false;const details=row.querySelector('details');if(details)details.open=true;
 row.scrollIntoView({block:'center'});row.querySelector('.widget-name')?.focus({preventScroll:true});
}
function wireInlineWidgetEditor(){
 if(!etsData)return;
 document.querySelectorAll('.widget-add').forEach(button=>button.onclick=()=>{
  if(widgetDrafts.length>=200)return message('Massimo 200 widget KNX',true);
  widgetDrafts.push(newWidget(button.dataset.kind));widgetDirty=true;revealWidgetEditor(widgetDrafts.length-1);
 });
 document.querySelectorAll('.widget-proposal').forEach(row=>{
  const index=Number(row.dataset.index),widget=widgetDrafts[index];
  const select=row.querySelector('.widget-room'),box=row.querySelector('.widget-custom-row');
  select.querySelector('option[value="__custom__"]').textContent='+ Crea stanza nell’edificio…';
  const parents=structureDraft.filter(n=>['building','floor'].includes(n.type)&&structureAncestorsActive(n.id));
  // Replace the legacy text-only custom room with a shared building node.
  const editor=document.createElement('div');editor.className='widget-custom-row';editor.hidden=true;
  editor.innerHTML=`${structureDraft.length?`<label>Edificio o piano<select class="new-room-parent"><option value="">Scegli collocazione…</option>${parents.map(n=>`<option value="${escapeHTML(n.id)}">${escapeHTML(nodePath(n.id))}</option>`).join('')}</select></label>`:'<label>Nome edificio<input class="new-room-building" maxlength="80" placeholder="Es. Negozio"></label>'}<label>Nome stanza<input class="new-room-name" maxlength="80" placeholder="Es. Ripostiglio"></label><div class="bar"><button class="new-room-create">Crea stanza e assegna</button><button class="new-room-cancel">Annulla</button></div><p class="small new-room-status" role="status">La stanza sarà disponibile anche in Edificio ETS e negli altri widget. Premi Salva bozza per conservarla.</p>`;
  box.replaceWith(editor);
  select.onchange=()=>{if(select.value==='__custom__'){editor.hidden=false;editor.querySelector('.new-room-name').focus();}else{editor.hidden=true;widget.room=select.value;widgetDirty=true;row.querySelector('.widget-room-status').textContent='Ambiente: '+widget.room;}};
  const parentSelect=editor.querySelector('.new-room-parent');
  if(parentSelect){const current=structureDraft.find(n=>n.type==='room'&&nodePath(n.id)===widget.room);parentSelect.value=current?.parent||(parents.length===1?parents[0].id:'');}
  editor.querySelector('.new-room-cancel').onclick=()=>{editor.hidden=true;select.value=widget.room;};
  editor.querySelector('.new-room-create').onclick=()=>{
   try{const path=createWidgetRoom(widget,editor.querySelector('.new-room-name').value,parentSelect?.value,editor.querySelector('.new-room-building')?.value||'');renderKeepingScroll();message('Stanza '+path+' creata e assegnata. Salva bozza per conservarla.');}
   catch(e){editor.querySelector('.new-room-status').textContent=e.message;}
  };
  row.querySelectorAll('.widget-ga').forEach(gaSelect=>{
   const manual=document.createElement('details');
   manual.innerHTML='<summary>Inserisci GA manualmente</summary><label>Indirizzo di gruppo<input class="manual-ga-value" placeholder="1/2/3" maxlength="8"></label><button class="manual-ga-assign">Associa GA</button><p class="small manual-ga-status" role="status">Salva l’associazione in NM Control. Il GA e i collegamenti ai dispositivi devono essere configurati anche in ETS; nessun telegramma viene inviato.</p>';
   gaSelect.after(manual);
   manual.querySelector('button').onclick=()=>{try{assignManualWidgetGA(widget,gaSelect.dataset.field,manual.querySelector('input').value);revealWidgetEditor(index);message('GA associato in bozza. Verifica DPT e collegamenti in ETS prima della creazione delle entità.');}catch(e){manual.querySelector('.manual-ga-status').textContent=e.message;}};
  });
 });
}

// Prepare every copy before mutating drafts. Addresses never wrap between levels.
function planWidgetCopies(widget, count, offsets){
 if(!widgetFields[widget.kind]||!Number.isInteger(count)||count<1||count>50||widgetDrafts.length+count>200)throw Error('Scegli da 1 a 50 copie, entro il limite di 200 widget.');
 if(!Array.isArray(offsets)||offsets.length!==3||offsets.some(n=>!Number.isInteger(n)||Math.abs(n)>255)||offsets.every(n=>n===0))throw Error('Indica almeno un incremento non nullo nei tre livelli GA.');
 const addresses=new Map((etsData?.addresses||[]).map(a=>[a.address,a]));
 const commands=new Set(widgetDrafts.map(w=>w.fields.command).filter(Boolean)),copies=[];
 for(let i=1;i<=count;i++){
  const fields={},warnings=[];
  for(const [key,label,expected] of widgetFields[widget.kind]){
   const ga=widget.fields[key]||'';fields[key]='';if(!ga)continue;
   if(!/^(?:[0-9]|[12][0-9]|3[01])\/[0-7]\/(?:[0-9]|[1-9][0-9]|1[0-9]{2}|2[0-4][0-9]|25[0-5])$/.test(ga))throw Error('GA sorgente non valido: '+ga);
   const parts=ga.split('/').map((n,k)=>Number(n)+offsets[k]*i);
   if(parts.some((n,k)=>n<0||n>[31,7,255][k]))throw Error('Copia '+i+': incremento fuori intervallo per '+ga+'. Nessuna copia creata.');
   const target=parts.join('/');fields[key]=target;
   const evidence=addresses.get(target);
   if(!evidence){warnings.push(label+': '+target+' assente in ETS');continue;}
   const raw=evidence.dpt||'';
   const match=raw.match(/^(?:DPST-|DPT-)?(\d+)[.-](\d+)$/);
   const dpt=match?Number(match[1])+'.'+match[2].padStart(3,'0'):'';
   const allowed=expected?.match(/\d+\.\d{3}/g)||[];
   if(dpt&&allowed.length&&!allowed.includes(dpt))throw Error('Copia '+i+', '+label+' ('+target+'): '+raw+' incompatibile con '+expected+'. Verifica il GA.');
   if(!dpt||!allowed.length)warnings.push(label+': codifica da verificare');
   if(!evidence.linked)warnings.push(label+': GA senza oggetti collegati');
  }
  if(!fields.command)throw Error('Associa prima il GA principale del widget sorgente.');
  if(commands.has(fields.command))throw Error('Comando '+fields.command+' già utilizzato: cambia incremento o numero di copie.');
  commands.add(fields.command);
  const name=widget.name.slice(0,65)+' · copia '+i;
  copies.push({kind:widget.kind,name,room:widget.room,fields,entity_id:'',visible:widget.visible!==false,command_mode:widget.command_mode||'toggle',warnings});
 }
 return copies;
}
function applyWidgetCopies(widget,count,offsets){
 const copies=planWidgetCopies(widget,count,offsets);
 widgetDrafts.push(...copies.map(c=>newWidget(c.kind,c.name,c.fields,'Duplicato · GA e DPT da verificare',c.room,'',c.visible,c.command_mode)));
 widgetDirty=true;return copies;
}
function wireWidgetDuplication(){
 document.querySelectorAll('.widget-proposal').forEach(row=>{
  const widget=widgetDrafts[Number(row.dataset.index)],box=document.createElement('details');
  box.innerHTML='<summary>Duplica con incremento GA</summary><p class="small">Crea copie in bozza senza collegamenti HA. Gli incrementi si applicano a tutti i GA compilati, una volta per copia.</p><div class="bar"><label>Copie<input class="copy-count" type="number" min="1" max="50" value="1"></label><label>Principale<input class="copy-offset" type="number" min="-31" max="31" value="0"></label><label>Intermedio<input class="copy-offset" type="number" min="-7" max="7" value="1"></label><label>Gruppo<input class="copy-offset" type="number" min="-255" max="255" value="0"></label></div><button class="copy-review">Verifica anteprima</button><div class="copy-result" role="status"></div><label class="copy-consent-label" hidden><input type="checkbox" class="copy-consent">Ho verificato gli indirizzi proposti; completo i dati segnalati prima dell’installazione.</label><button class="copy-apply" hidden>Crea copie in bozza</button>';
  row.append(box);let proof='';
  const inputs=()=>[Number(box.querySelector('.copy-count').value),[...box.querySelectorAll('.copy-offset')].map(e=>e.value===''?NaN:Number(e.value))];
  const signature=()=>JSON.stringify([widget,widgetDrafts,etsData?.addresses,inputs()]);
  const result=box.querySelector('.copy-result'),apply=box.querySelector('.copy-apply'),consentLabel=box.querySelector('.copy-consent-label'),consent=box.querySelector('.copy-consent');
  const invalidate=()=>{proof='';apply.hidden=true;consentLabel.hidden=true;consent.checked=false;result.textContent='';};
  box.querySelectorAll('input[type="number"]').forEach(e=>e.oninput=invalidate);
  box.querySelector('.copy-review').onclick=()=>{
   invalidate();try{
    const copies=planWidgetCopies(widget,...inputs());
    result.innerHTML=copies.map(c=>`<p><b>${escapeHTML(c.name)}</b> · ${escapeHTML(c.room)}</p><ul>${Object.entries(c.fields).filter(([,v])=>v).map(([key,ga])=>`<li>${escapeHTML(widgetFields[c.kind].find(f=>f[0]===key)[1])}: ${escapeHTML(widget.fields[key])} → <b>${escapeHTML(ga)}</b></li>`).join('')}</ul>${c.warnings.length?`<p class="warning">${c.warnings.map(escapeHTML).join('<br>')}</p>`:''}`).join('');
    proof=signature();apply.hidden=false;consentLabel.hidden=false;
   }catch(e){result.textContent=e.message;}
  };
  apply.onclick=()=>{try{
   if(!proof||proof!==signature())throw Error('Configurazione cambiata: verifica nuovamente l’anteprima.');
   if(!consent.checked)throw Error('Conferma la verifica degli indirizzi proposti.');
   const first=widgetDrafts.length,copies=applyWidgetCopies(widget,...inputs());revealWidgetEditor(first);message(copies.length+' copie in bozza. Assegna le stanze e salva le funzioni.');
  }catch(e){result.textContent=e.message;}};
 });
}
