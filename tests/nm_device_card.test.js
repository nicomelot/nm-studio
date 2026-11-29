const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const ctx=vm.createContext({customElements:{whenDefined:()=>new Promise(()=>{})}});vm.runInContext(fs.readFileSync(require('node:path').join(__dirname,'../nm_bridge/nm-device-card.js'),'utf8'),ctx);
test('device week accepts clock and solar offsets with only supported commands',()=>{const week=Array.from({length:7},()=>[['sunrise:-30','open'],['sunset:20','position:35']]);assert.equal(ctx.ndValidate(week,['open','position']).length,7);for(const slot of [['sunrise:181','open'],['24:00','open'],['08:00','position:101'],['08:00','on'],['08:00','position:2.5']]){week[0]=[slot];assert.throws(()=>ctx.ndValidate(week,['open','position']))}});
test('duplicate events and empty weeks are rejected',()=>{assert.throws(()=>ctx.ndValidate(Array.from({length:7},()=>[]),['on']));assert.throws(()=>ctx.ndValidate(Array.from({length:7},()=>[['08:00','on'],['08:00','on']]),['on']))});

test('color capabilities respect domains, restrictions and native temperature limits',()=>{
 const a={supported_color_modes:['rgb','color_temp'],min_color_temp_kelvin:2200,max_color_temp_kelvin:6000};
 assert.equal(ctx.ndColorCapabilities('light.a',a).rgb,true);
 assert.equal(ctx.ndColorCapabilities('light.a',a).temperature,true);
 for(const entity of ['switch.a','cover.a'])assert.equal(ctx.ndColorCapabilities(entity,a).rgb,false);
 for(const actions of [[],['off'],['on','off']])assert.equal(ctx.ndColorCapabilities('light.a',a,actions).rgb,false);
 for(const mode of ['hs','xy','rgb','rgbw','rgbww'])assert.equal(ctx.ndColorCapabilities('light.a',{supported_color_modes:[mode]}).rgb,true);
 for(const mode of ['onoff','brightness','white','unknown'])assert.equal(ctx.ndColorCapabilities('light.a',{supported_color_modes:[mode]}).rgb,false);
 for(const bad of [null,0,'2200',NaN,Infinity,7000])assert.equal(ctx.ndColorCapabilities('light.a',{...a,min_color_temp_kelvin:bad}).temperature,false);
 assert.equal(ctx.ndColorCapabilities('light.a',{...a,supported_color_modes:['rgb']}).temperature,false);
});
test('color payload validates before dispatch and never mixes modes',()=>{
 const c={rgb:true,temperature:true,min:2200,max:6000};
 assert.equal(JSON.stringify(ctx.ndColorPayload('rgb','#FF8000',c)),JSON.stringify({rgb_color:[255,128,0]}));
 for(const k of [2200,6000])assert.equal(ctx.ndColorPayload('temperature',k,c).color_temp_kelvin,k);
 for(const k of [2199,6001,NaN,Infinity,2500.5,'3000',null])assert.throws(()=>ctx.ndColorPayload('temperature',k,c));
 for(const v of ['red','#fff','#zz0000','<script>'])assert.throws(()=>ctx.ndColorPayload('rgb',v,c));
 assert.throws(()=>ctx.ndColorPayload('rgb','#ffffff',{rgb:false}));
 assert.equal(ctx.ndRgbHex([255,0,16]),'#ff0010');
 for(const v of [null,[255,0],[256,0,0],[0,-1,0],[1.5,0,0]])assert.equal(ctx.ndRgbHex(v),null);
});
test('manual colors dispatch only after an explicit action and reject capability loss',async()=>{
 let Card;const calls=[];
 class Base{attrs(){return this.a}async service(entity,service,data){if(!this.ok)throw Error('Unavailable');calls.push({entity,service,data})}message(){}}
 const context=vm.createContext({HTMLElement:class{},window:{},customElements:{whenDefined:()=>Promise.resolve(),get:n=>n==='nm-climate-card'?Base:null,define:(n,c)=>{if(n==='nm-device-card')Card=c}}});
 vm.runInContext(fs.readFileSync(require('node:path').join(__dirname,'../nm_bridge/nm-device-card.js'),'utf8'),context);await Promise.resolve();
 const card=new Card();card.config={entity:'light.test'};card.a={supported_color_modes:['rgb','color_temp'],min_color_temp_kelvin:2000,max_color_temp_kelvin:6500};card.ok=true;
 assert.match(card.colorControls(),/set-color/);assert.match(card.colorControls(),/set-kelvin/);assert.equal(calls.length,0);
 await card.applyColor('rgb','#0080ff');assert.equal(JSON.stringify(calls[0]),JSON.stringify({entity:'light.test',service:'turn_on',data:{rgb_color:[0,128,255]}}));
 await card.applyColor('temperature',2700);assert.equal(calls[1].data.color_temp_kelvin,2700);
 card.ok=false;await assert.rejects(card.applyColor('rgb','#ffffff'));assert.equal(calls.length,2);
 card.ok=true;card.config.actions=['off'];assert.equal(card.colorControls(),'');await assert.rejects(card.applyColor('rgb','#ffffff'));assert.equal(calls.length,2);
 card.config.actions=undefined;card.a.supported_color_modes=['brightness'];await assert.rejects(card.applyColor('temperature',2700));assert.equal(calls.length,2);
});

test('group summaries use only explicit deduplicated members and report missing feedback',()=>{
 const states={'light.a':{state:'off'},'light.b':{state:'on'},'light.c':{state:'unavailable'},'cover.a':{state:'closed'},'cover.b':{state:'open',attributes:{current_position:50}},'cover.c':{state:'open',attributes:{current_position:100}}};
 assert.equal(ctx.ndGroupSummary([],states,false),'Comando di gruppo');
 assert.equal(ctx.ndGroupSummary(['light.a','light.a'],states,false),'Tutte spente');
 assert.equal(ctx.ndGroupSummary(['light.a','light.b'],states,false),'1/2 accese');
 assert.match(ctx.ndGroupSummary(['light.a','light.c'],states,false),/stati mancanti/);
 assert.equal(ctx.ndGroupSummary(['cover.a'],states,true),'Tutte chiuse');
 assert.match(ctx.ndGroupSummary(['cover.a','cover.b'],states,true),/Posizioni diverse/);
 assert.equal(ctx.ndGroupSummary(['cover.b','cover.c'],states,true),'Posizioni diverse');
 assert.match(ctx.ndGroupSummary(['cover.a','cover.missing'],states,true),/1\/2 stati disponibili/);
});
test('command-only unknown is usable, unavailable stays blocked and only the general entity receives commands',async()=>{
 let Card;const calls=[];class Base{state(id){return this._hass.states[id]}available(id){return !!this.state(id)&&!['unknown','unavailable'].includes(this.state(id).state)}attrs(){return this.state(this.config.entity)?.attributes||{}}message(){}async service(){throw Error('Unexpected base call')}}
 const c=vm.createContext({HTMLElement:class{},window:{},customElements:{whenDefined:()=>Promise.resolve(),get:n=>n==='nm-climate-card'?Base:null,define:(n,v)=>{if(n==='nm-device-card')Card=v}}});vm.runInContext(fs.readFileSync(require('node:path').join(__dirname,'../nm_bridge/nm-device-card.js'),'utf8'),c);await Promise.resolve();
 const card=new Card();card.config={entity:'cover.general',command_only:true,group_members:['cover.a']};card._hass={states:{'cover.general':{state:'unknown',attributes:{supported_features:15}}},callService:async(...a)=>calls.push(a)};
 assert.equal(card.available('cover.general'),true);assert.equal(JSON.stringify(card.commands()),JSON.stringify(['open','close','stop']));await card.command('open');assert.equal(calls.length,1);assert.equal(calls[0][2].entity_id,'cover.general');await assert.rejects(card.command('position',50));
 card._hass.states['cover.general'].state='unavailable';await assert.rejects(card.command('close'));assert.equal(calls.length,1);
 card.config={entity:'light.off',actions:['off']};card._hass.states['light.off']={state:'unknown',attributes:{supported_color_modes:['brightness']}};
 assert.equal(card.reading(),'Comando di gruppo');await card.command('off');await assert.rejects(card.command('on'));assert.equal(calls[1][1],'turn_off');assert.equal(calls[1][2].entity_id,'light.off');
 card.config={entity:'light.off'};assert.equal(card.available('light.off'),false);
});

test('manual percentage uses actual feedback and validates commands before service calls',async()=>{
 let Card;const calls=[];class Base{state(id){return this._hass.states[id]}available(id){return !!this.state(id)&&!['unknown','unavailable'].includes(this.state(id).state)}attrs(){return this.state(this.config.entity)?.attributes||{}}message(){}async service(...args){calls.push(args)}}
 const context=vm.createContext({HTMLElement:class{},window:{},customElements:{whenDefined:()=>Promise.resolve(),get:n=>n==='nm-climate-card'?Base:null,define:(n,c)=>{if(n==='nm-device-card')Card=c}}});
 vm.runInContext(fs.readFileSync(require('node:path').join(__dirname,'../nm_bridge/nm-device-card.js'),'utf8'),context);await Promise.resolve();
 const card=new Card();card.config={entity:'light.test'};card._hass={states:{'light.test':{state:'off',attributes:{brightness:200,supported_color_modes:['brightness']}}}};
 assert.equal(card.percentage(),0);const state=card._hass.states['light.test'];state.state='on';assert.equal(card.percentage(),78);
 delete state.attributes.brightness;assert.equal(card.percentage(),null);state.state='unavailable';assert.equal(card.percentage(),null);state.state='on';
 for(const v of [-1,101,NaN,Infinity,25.5,'50',null,undefined])await assert.rejects(card.command('brightness',v));assert.equal(calls.length,0);
 await card.command('brightness',0);await card.command('brightness',100);assert.equal(calls[0][2].brightness_pct,0);assert.equal(calls[1][2].brightness_pct,100);
 card.config.actions=['off'];assert.equal(card.percentage(),null);await assert.rejects(card.command('brightness',50));assert.equal(calls.length,2);
 card.config={entity:'cover.test'};card._hass.states['cover.test']={state:'open',attributes:{supported_features:15,current_position:35}};
 assert.equal(card.percentage(),35);await card.command('position',72);assert.equal(calls[2][1],'set_cover_position');assert.equal(calls[2][2].position,72);
 card.config.command_only=true;assert.equal(card.percentage(),null);await assert.rejects(card.command('position',50));assert.equal(calls.length,3);
});
