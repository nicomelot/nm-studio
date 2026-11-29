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
 return {covers:individualCovers,coversOpen,temperatures:readings('temperature','current_temperature',temperatureUnit),humidity:readings('humidity','current_humidity','%'),lights:individual,lightsOn:individual.filter(x=>states[x.entity].state==='on').length,openings,open,alerts,missing};
}

class NMRoomCard extends HTMLElement {
 constructor(){super();this.attachShadow({mode:'open'});this._expanded=false;}
 setConfig(c){
  if(!Array.isArray(c.entities)||c.entities.length>300||c.entities.some(x=>!x||! /^(light|switch|cover|climate|sensor|binary_sensor|fan|media_player|button|input_button)\.[a-z0-9_]+$/.test(x.entity)))throw Error('Scegli le entità del riepilogo stanza');
  this.config={...c,entities:c.entities.map(x=>({...x,name:String(x.name||x.entity)}))};this.draw();
 }
 set hass(h){this._hass=h;this.draw();}
 getCardSize(){return 3;}
 getGridOptions(){return {columns:12,rows:'auto',min_columns:6};}
 connectedCallback(){this.draw();}
 draw(){
  if(!this.config||!this._hass)return;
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
