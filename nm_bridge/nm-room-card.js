/* Room summaries use selected project entities only. No timers or service calls. */
function nmRoomSummary(config, states, temperatureUnit='°C') {
 const items=[...new Map(config.entities.map(x=>[x.entity,x])).values()];
 const available=s=>s && !['unknown','unavailable',''].includes(s.state);
 const number=v=>v!==null && v!==undefined && String(v).trim()!=='' && Number.isFinite(Number(v));
 const missing=items.filter(x=>!available(states[x.entity])&&!(x.command_only&&states[x.entity]?.state==='unknown'));
 const live=items.filter(x=>available(states[x.entity]));
 const lights=live.filter(x=>!x.command_only).filter(x=>x.entity.startsWith('light.') || x.kind==='light' || x.kind==='dimmer');
 // Exclude aggregate lights when selected members are also displayed.
 const lightIds=new Set(lights.map(x=>x.entity));
 const individual=lights.filter(x=>!(states[x.entity].attributes?.entity_id||[]).some?.(id=>lightIds.has(id)));
 const covers=live.filter(x=>x.entity.startsWith('cover.')&&!x.command_only);
 const coverIds=new Set(covers.map(x=>x.entity));
 const individualCovers=covers.filter(x=>!(states[x.entity].attributes?.entity_id||[]).some?.(id=>coverIds.has(id)));
 const coversOpen=individualCovers.filter(x=>['open','opening','closing'].includes(states[x.entity].state));
 const openings=live.filter(x=>x.entity.startsWith('binary_sensor.') && ['door','window','opening','garage_door'].includes(states[x.entity].attributes?.device_class));
 const open=openings.filter(x=>states[x.entity].state==='on');
 const climates=live.filter(x=>x.entity.startsWith('climate.'));
 const active=climates.filter(x=>['heating','cooling'].includes(states[x.entity].attributes?.hvac_action));
 const readings=(deviceClass,attribute,unit)=>{
  const sensors=live.filter(x=>x.entity.startsWith('sensor.') && states[x.entity].attributes?.device_class===deviceClass && number(states[x.entity].state));
  const source=sensors.length?sensors:climates.filter(x=>number(states[x.entity].attributes?.[attribute]));
  return source.map(x=>({entity:x.entity,name:x.name,value:sensors.length?Number(states[x.entity].state):Number(states[x.entity].attributes[attribute]),unit:sensors.length?(states[x.entity].attributes.unit_of_measurement||''):unit}));
 };
 const alerts=[];
 if(config.room && config.room!=='Da assegnare' && open.length && active.length)alerts.push({text:'Apertura rilevata mentre il clima riscalda o raffresca',entities:[...open,...active]});
 for(const x of live){const a=states[x.entity].attributes||{};
  if(x.entity.startsWith('binary_sensor.') && a.device_class==='problem' && states[x.entity].state==='on')alerts.push({text:'Segnalazione del dispositivo: '+x.name,entities:[x]});
 }
 if(missing.length)alerts.push({text:missing.length+' dispositivi senza stato disponibile',entities:missing});
 return {activeClimates:active,covers:individualCovers,coversOpen,temperatures:readings('temperature','current_temperature',temperatureUnit),humidity:readings('humidity','current_humidity','%'),lights:individual,lightsOn:individual.filter(x=>states[x.entity].state==='on').length,openings,open,alerts,missing};
}

class NMRoomCard extends HTMLElement {
 constructor(){super();this.attachShadow({mode:'open'});this._expanded=false;}
 setConfig(c){
  if(!Array.isArray(c.entities)||c.entities.length>300||c.entities.some(x=>!x||! /^(light|switch|cover|climate|sensor|binary_sensor|fan|media_player|button|input_button)\.[a-z0-9_]+$/.test(x.entity)))throw Error('Scegli le entità del riepilogo stanza');
  this._listSignature=null;this.config={...c,entities:c.entities.map(x=>({...x,name:String(x.name||x.entity)}))};this.draw();
 }
 set hass(h){this._hass=h;this.draw();}
 getCardSize(){return 3;}
 getGridOptions(){return {columns:12,rows:'auto',min_columns:6};}
 connectedCallback(){this.draw();}
 drawCompact(){
  const states=this._hass.states||{},s=nmRoomSummary(this.config,states,this._hass.config?.unit_system?.temperature||'°C');
  this._summary=s;
  if(!this.shadowRoot.querySelector('#room-dialog')){
   this.shadowRoot.innerHTML=`<style>
    :host{display:block}*{box-sizing:border-box}ha-card{padding:12px;border-radius:14px;color:var(--primary-text-color);background:var(--ha-card-background,var(--card-background-color))}.top{display:flex;align-items:center;justify-content:space-between;gap:8px}.title{font-size:15px;font-weight:600;min-width:0;overflow-wrap:anywhere}.chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}button{font:inherit;color:inherit;min-height:44px;border:1px solid var(--divider-color);border-radius:12px;padding:8px 10px;background:var(--secondary-background-color);cursor:pointer}button:focus-visible{outline:2px solid var(--primary-color);outline-offset:2px}.all{background:transparent;border:0;font-size:13px}.chip{font-size:13px}.chip[data-active="true"]{color:var(--primary-color)}.warning{color:var(--warning-color,#d89b25)}button[hidden]{display:none}dialog{color:var(--primary-text-color);background:var(--card-background-color);border:1px solid var(--divider-color);border-radius:18px;padding:16px;width:min(480px,calc(100vw - 16px));max-height:calc(100dvh - 24px);overflow:auto}dialog::backdrop{background:#0009}.head{display:flex;align-items:center;justify-content:space-between;gap:8px;position:sticky;top:-16px;background:var(--card-background-color);padding:8px 0}.head h2{font-size:18px;margin:0}#room-close{min-width:44px}.list{display:grid;gap:6px}.list button{text-align:left;width:100%;overflow-wrap:anywhere}.list small{display:block;color:var(--secondary-text-color);margin-top:4px}.note{font-size:12px;color:var(--secondary-text-color)}
   </style><ha-card><div class="top"><span class="title"></span><button class="all" data-filter="all">Dispositivi ›</button></div><div class="chips">${[['lights','Luci'],['covers','Tapparelle'],['climate','Clima'],['openings','Aperture'],['readings','Misure'],['alerts','Avvisi']].map(([k,n])=>`<button class="chip" data-filter="${k}" aria-label="${n}"></button>`).join('')}</div></ha-card><dialog id="room-dialog"><div class="head"><h2 id="room-title"></h2><button id="room-close" aria-label="Chiudi popup">✕</button></div><div class="list"></div><p class="note">Gli stati mancanti non sono considerati spenti o chiusi.</p></dialog>`;
   this.shadowRoot.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{this._filter=b.dataset.filter;this._opener=b;this.updateList();this.shadowRoot.querySelector('dialog').showModal();});
   const dialog=this.shadowRoot.querySelector('dialog');
   this.shadowRoot.querySelector('#room-close').onclick=()=>dialog.close();dialog.addEventListener('close',()=>this._opener?.focus());
  }
  this.shadowRoot.querySelector('.title').textContent=this.config.name||'Stanza';
  const entries={lights:[s.lights.length,s.lightsOn+' luci accese',s.lightsOn],covers:[s.covers.length,s.coversOpen.length+' tapparelle non chiuse',s.coversOpen.length],climate:[this.config.entities.some(x=>x.entity.startsWith('climate.')),s.activeClimates.length+' clima attivi',s.activeClimates.length],openings:[s.openings.length,s.open.length+' aperture',s.open.length],readings:[s.temperatures.length+s.humidity.length,[...s.temperatures,...s.humidity].map(x=>`${x.value} ${x.unit}`).slice(0,2).join(' · '),0],alerts:[s.alerts.length,s.alerts.length+' avvisi',s.alerts.length]};
  for(const [key,[show,text,active]] of Object.entries(entries)){const b=this.shadowRoot.querySelector(`[data-filter="${key}"]`);b.hidden=!show;b.textContent=text;b.dataset.active=String(active>0);b.classList.toggle('warning',key==='alerts');}
  if(this.shadowRoot.querySelector('dialog').open)this.updateList();
 }
 updateList(){
  const s=this._summary,states=this._hass.states||{},filter=this._filter||'all';
  const sets={all:[...new Map(this.config.entities.map(x=>[x.entity,x])).values()],lights:s.lights.filter(x=>states[x.entity]?.state==='on'),covers:s.coversOpen,climate:s.activeClimates,openings:s.open,readings:[...s.temperatures,...s.humidity],alerts:[...new Map(s.alerts.flatMap(a=>a.entities).map(x=>[x.entity,x])).values()]};
  const labels={all:'Dispositivi',lights:'Luci accese',covers:'Tapparelle non chiuse',climate:'Climatizzazione attiva',openings:'Aperture',readings:'Temperature e umidità',alerts:'Avvisi'};
  const statuses={on:'Acceso',off:'Spento',open:'Aperta',closed:'Chiusa',opening:'In apertura',closing:'In chiusura',unknown:'Stato sconosciuto',unavailable:'Non disponibile',heat:'Riscaldamento',cool:'Raffrescamento',heating:'Riscaldamento in corso',cooling:'Raffrescamento in corso'};
  const root=this.shadowRoot,host=root.querySelector('.list'),focused=root.activeElement?.dataset.entity;
  const rows=sets[filter]||sets.all;
  const signature=JSON.stringify([filter,rows.map(x=>[x,states[x.entity]?.state,states[x.entity]?.attributes?.hvac_action]),s.alerts]);
  if(signature===this._listSignature)return;this._listSignature=signature;
  root.querySelector('#room-title').textContent=labels[filter]+' · '+(this.config.name||'Stanza');host.replaceChildren();
  if(!rows.length){const p=document.createElement('p');p.textContent='Nessun dispositivo in questo stato.';host.append(p);}
  for(const x of rows){const b=document.createElement('button');b.dataset.entity=x.entity;b.textContent=x.name||x.entity;const detail=document.createElement('small'),state=states[x.entity];detail.textContent=x.value!==undefined?`${x.value} ${x.unit}`:x.command_only&&state?.state==='unknown'?'Comando di gruppo':statuses[filter==='climate'?state?.attributes?.hvac_action:state?.state]||state?.state||'Non disponibile';b.append(detail);b.onclick=()=>{root.querySelector('dialog').close();this.dispatchEvent(new CustomEvent('hass-more-info',{detail:{entityId:x.entity},bubbles:true,composed:true}));};host.append(b);}
  if(filter==='alerts')for(const alert of s.alerts){const p=document.createElement('p');p.className='note';p.textContent=alert.text;host.append(p);}
  if(focused)[...host.querySelectorAll('button')].find(b=>b.dataset.entity===focused)?.focus();
 }

 draw(){
  if(!this.config||!this._hass)return;
  if(this.config.compact!==false){this.drawCompact();return;}
  const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const s=nmRoomSummary(this.config,this._hass.states||{},this._hass.config?.unit_system?.temperature||'°C');
  const stateLabels={on:'Acceso',off:'Spento',open:'Aperto',closed:'Chiuso',heating:'Riscaldamento',cooling:'Raffrescamento',heat:'Riscaldamento',cool:'Raffrescamento',idle:'In attesa',unavailable:'Non disponibile',unknown:'Sconosciuto'};
  const button=(x,text)=>`<button data-entity="${e(x.entity)}" title="${e(x.name)}">${e(text)}</button>`;
  const readings=(list)=>list.map(x=>button(x,`${x.name}: ${new Intl.NumberFormat(this._hass.locale?.language||'it',{maximumFractionDigits:1}).format(x.value)} ${x.unit}`)).join('');
  const metrics=[s.lights.length?`${s.lightsOn} / ${s.lights.length} luci accese`:'',s.covers.length?`${s.coversOpen.length} / ${s.covers.length} tapparelle non chiuse`:'',s.openings.length?`${s.open.length} / ${s.openings.length} aperture rilevate`:''].filter(Boolean);
  const signature=JSON.stringify([this.config,s,this.config.entities.map(x=>this._hass.states?.[x.entity]?.state),this._expanded]);
  if(signature===this._signature)return;this._signature=signature;
  // Preserve keyboard focus when a live state updates the card.
  const focused=this.shadowRoot.activeElement?.dataset;
  this.shadowRoot.innerHTML=`<style>
   :host{display:block}ha-card{padding:18px;border-radius:var(--ha-card-border-radius,16px);color:var(--primary-text-color);background:var(--ha-card-background,var(--card-background-color));border:1px solid var(--divider-color)}
   h2{font-size:1.15rem;margin:0 0 4px}p{margin:6px 0;color:var(--secondary-text-color)}.path{font-size:.8rem;overflow-wrap:anywhere}.metrics{font-weight:600;color:var(--primary-text-color);margin:12px 0}.readings{display:flex;flex-wrap:wrap;gap:6px}
   button{font:inherit;font-size:.9rem;min-height:44px;padding:8px 12px;border:1px solid var(--divider-color);border-radius:10px;background:var(--secondary-background-color);color:var(--primary-text-color);cursor:pointer;text-align:left;overflow-wrap:anywhere;max-width:100%}button:focus-visible{outline:2px solid var(--primary-color);outline-offset:2px}.toggle{margin-top:12px;width:100%}
   .alert{border-left:3px solid var(--warning-color,#e7ac43);padding:8px 10px;margin-top:12px;background:var(--secondary-background-color);border-radius:6px}.alert p{color:var(--primary-text-color)}.alert button{margin:3px}.devices{display:grid;gap:6px;margin-top:10px}.note{font-size:.8rem;margin-top:10px}
  </style><ha-card><h2>${e(this.config.name||'Stanza')}</h2><p class="path">${e(this.config.room||'')}</p>${metrics.length?`<p class="metrics">${e(metrics.join(' · '))}</p>`:''}<div class="readings">${s.lights.filter(x=>this._hass.states[x.entity].state==='on').map(x=>button(x,x.name+' · Accesa')).join('')}${s.coversOpen.map(x=>button(x,x.name+' · Non chiusa')).join('')}${readings(s.temperatures)}${readings(s.humidity)}</div>${s.alerts.map(a=>`<div class="alert"><p>${e(a.text)}</p>${a.entities.map(x=>button(x,x.name)).join('')}</div>`).join('')}<button class="toggle" data-toggle="1" aria-expanded="${this._expanded}">${this._expanded?'Nascondi':'Mostra'} dispositivi della stanza</button>${this._expanded?`<div class="devices">${this.config.entities.map(x=>{const st=this._hass.states?.[x.entity];return button(x,x.name+' · '+(x.command_only&&st&&st.state!=='unavailable'?'Comando di gruppo':st?(stateLabels[st.state]||st.state):'Non disponibile'));}).join('')}</div>`:''}<p class="note">Riepilogo dei dispositivi selezionati. Gli avvisi non eseguono comandi.</p></ha-card>`;
  this.shadowRoot.querySelector('[data-toggle]').onclick=()=>{this._expanded=!this._expanded;this.draw();};
  this.shadowRoot.querySelectorAll('[data-entity]').forEach(b=>b.onclick=()=>this.dispatchEvent(new CustomEvent('hass-more-info',{detail:{entityId:b.dataset.entity},bubbles:true,composed:true})));
  if(focused?.entity)[...this.shadowRoot.querySelectorAll('[data-entity]')].find(b=>b.dataset.entity===focused.entity)?.focus();
  else if(focused?.toggle)this.shadowRoot.querySelector('[data-toggle]').focus();
 }
}
if(!customElements.get('nm-room-card'))customElements.define('nm-room-card',NMRoomCard);
