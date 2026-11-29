const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../nm_bridge/nm-climate-card.js'),'utf8');
const ctx=vm.createContext({HTMLElement:class{},customElements:{get:()=>true},window:{}});vm.runInContext(source,ctx);
test('week rejects invalid, duplicate and unsupported setpoints before any service call',()=>{
 const week=Array.from({length:7},()=>[['08:00',21],['06:30',18]]);
 assert.equal(ctx.ncValidate(week,7,30)[0][0][0],'06:30');
 for(const rows of [[['24:00',21]],[['08:00',21],['08:00',22]],[['08:00',null]],[['08:00',100]],[['08:00',21.2]]]){week[0]=rows;assert.throws(()=>ctx.ncValidate(week,7,30,.5))}
 assert.throws(()=>ctx.ncValidate(Array.from({length:7},()=>[]),7,30));
});
test('missing day is an empty editable draft and values are escaped',()=>{
 assert.equal(ctx.ncWeek({}, {days:['input_text.x']})[0].length,0);
 assert.equal(vm.runInContext('ncEscape("<script>")',ctx), '&lt;script&gt;');
 assert.ok(!source.includes('SUPERVISOR_TOKEN'));assert.ok(!source.includes('hassio/'));
});
test('new text helpers accept initial writes, offline helpers and unknown climates remain blocked',async()=>{
 const service=vm.runInContext('NMClimateCard.prototype.service',ctx),calls=[];
 const card={available:()=>false,state:()=>({state:'unknown'}),_hass:{callService:async(...a)=>calls.push(a)}};
 await service.call(card,'input_text.week','set_value',{value:'{}'});
 assert.equal(calls.length,1);
 await assert.rejects(service.call(card,'climate.demo','set_temperature',{temperature:22}),/non disponibile/);
 card.state=()=>({state:'unavailable'});
 await assert.rejects(service.call(card,'input_text.week','set_value',{value:'{}'}),/non disponibile/);
 assert.equal(calls.length,1);
});

test('temporary hold writes one persistent request, validates limits and preserves week',async()=>{
 const c=vm.createContext({HTMLElement:class{},customElements:{get:()=>true},window:{},crypto:require('node:crypto').webcrypto});vm.runInContext(source,c);
 const card=vm.runInContext('Object.create(NMClimateCard.prototype)',c),writes=[];
 const commit={v:'a'.repeat(32),enabled:true};let state=JSON.stringify(commit);
 card.config={entity:'climate.a',schedule:{commit:'input_text.week'}};
 card.state=()=>({state});card.attrs=()=>({min_temp:7,max_temp:30,target_temp_step:.5});card.message=()=>{};
 const target={value:'22',checkValidity:()=>true};card.shadowRoot={querySelector:id=>id==='#target'?target:{value:'2'}};
 card.service=async(...args)=>writes.push(args);
 await card.requestHold(false);assert.equal(writes.length,1);assert.equal(writes[0][0],'input_text.week');assert.equal(writes[0][1],'set_value');
 const request=JSON.parse(writes[0][2].value);assert.equal(request.v,commit.v);assert.equal(request.enabled,true);assert.equal(request.hold.temperature,22);assert.ok(request.hold.until>Date.now()/1000+7100);assert.equal(request.hold.id.length,32);assert.ok(writes[0][2].value.length<=255);
 state=JSON.stringify(request);await card.requestHold(true);const resumed=JSON.parse(writes[1][2].value);assert.equal(resumed.hold.id,request.hold.id);assert.equal(resumed.hold.resume,true);
 target.value='40';await assert.rejects(card.requestHold(false));state=JSON.stringify({...commit,enabled:false});await assert.rejects(card.requestHold(false));assert.equal(writes.length,2);
});
