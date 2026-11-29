const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const ctx=vm.createContext({HTMLElement:class{},customElements:{get:()=>false,define:()=>{}}});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../nm_bridge/nm-room-card.js'),'utf8'),ctx);
const item=(entity,kind='homeassistant')=>({entity,name:entity,kind});
const state=(state,attributes={})=>({state,attributes});
test('selected room entities only; unavailable is not off and mode alone is not activity',()=>{
 const config={room:'Casa / Sala',entities:[item('light.a'),item('light.b'),item('binary_sensor.window'),item('climate.room')]};
 const states={'light.a':state('on'),'light.b':state('unavailable'),'binary_sensor.window':state('on',{device_class:'window'}),'climate.room':state('heat',{hvac_action:'idle',current_temperature:20}),'light.other':state('on')};
 let result=ctx.nmRoomSummary(config,states);assert.equal(result.lightsOn,1);assert.equal(result.lights.length,1);assert.equal(result.missing.length,1);assert.equal(result.alerts.length,1);
 states['climate.room'].attributes.hvac_action='heating';result=ctx.nmRoomSummary(config,states);assert.equal(result.alerts.length,2);assert.equal(result.alerts[0].entities.length,2);
 assert.equal(ctx.nmRoomSummary({...config,room:'Da assegnare'},states).alerts.length,1);
 states['binary_sensor.window'].state='unavailable';result=ctx.nmRoomSummary(config,states);assert.equal(result.open.length,0);assert.equal(result.alerts.length,1);
});
test('temperature uses measured sensors with units; missing measurement is never zero',()=>{
 const config={entities:[item('sensor.temp'),item('sensor.bad'),item('climate.room'),item('sensor.humidity')]};
 const states={'sensor.temp':state('68',{device_class:'temperature',unit_of_measurement:'°F'}),'sensor.bad':state('',{device_class:'temperature'}),'climate.room':state('heat',{current_temperature:21,current_humidity:44}),'sensor.humidity':state('unknown',{device_class:'humidity'})};
 let result=ctx.nmRoomSummary(config,states,'°C');assert.equal(result.temperatures.length,1);assert.equal(result.temperatures[0].value,68);assert.equal(result.temperatures[0].unit,'°F');assert.equal(result.humidity[0].value,44);
 states['sensor.temp'].state='unavailable';result=ctx.nmRoomSummary(config,states,'°C');assert.equal(result.temperatures[0].value,21);
 states['climate.room'].attributes.current_temperature=null;assert.equal(ctx.nmRoomSummary(config,states).temperatures.length,0);
});
test('deduplicates selected identities and aggregate lights, ignores unrelated binary sensors',()=>{
 const config={entities:[item('light.a'),item('light.a'),item('light.group'),item('switch.socket'),item('binary_sensor.motion'),item('binary_sensor.filter')]};
 const states={'light.a':state('on'),'light.group':state('on',{entity_id:['light.a']}),'switch.socket':state('on'),'binary_sensor.motion':state('on',{device_class:'motion'}),'binary_sensor.filter':state('on',{device_class:'problem'})};
 const result=ctx.nmRoomSummary(config,states);assert.equal(result.lightsOn,1);assert.equal(result.open.length,0);assert.equal(result.alerts.length,1);assert.equal(result.alerts[0].entities[0].entity,'binary_sensor.filter');
});

test('command-only controls do not count as lights or missing feedback, but unavailable remains a fault',()=>{
 const config={entities:[{entity:'light.off',command_only:true},{entity:'cover.general',command_only:true},{entity:'light.real'}]};
 const states={'light.off':{state:'off'},'cover.general':{state:'unknown'},'light.real':{state:'on'}};
 let s=ctx.nmRoomSummary(config,states);assert.equal(s.lights.length,1);assert.equal(s.lightsOn,1);assert.equal(s.missing.length,0);
 states['cover.general'].state='unavailable';s=ctx.nmRoomSummary(config,states);assert.equal(s.missing.length,1);
});

test('cover overview lists open and moving covers, deduplicates groups and preserves unknowns',()=>{
 const config={entities:['cover.a','cover.b','cover.c','cover.d','cover.e','cover.group','cover.a'].map(x=>item(x))};
 config.entities.push({entity:'cover.general',command_only:true});
 const states={'cover.a':state('open'),'cover.b':state('closed'),'cover.c':state('closing'),'cover.d':state('unknown'),'cover.e':state('unavailable'),'cover.group':state('open',{entity_id:['cover.a','cover.b']}),'cover.general':state('unknown')};
 const r=ctx.nmRoomSummary(config,states);assert.equal(r.covers.length,3);assert.equal(r.coversOpen.length,2);assert.equal(r.missing.length,2);
 states['cover.a'].state='closed';states['cover.c'].state='closed';assert.equal(ctx.nmRoomSummary(config,states).coversOpen.length,0);
});

test('whole-house climate overview counts actual activity and preserves missing devices',()=>{
 const config={scope:'home',entities:[item('climate.a'),item('climate.b'),item('climate.c'),item('climate.a')]};
 const states={'climate.a':state('heat',{hvac_action:'heating'}),'climate.b':state('heat',{hvac_action:'idle'}),'climate.c':state('unavailable')};
 const r=ctx.nmRoomSummary(config,states);assert.equal(r.activeClimates.length,1);assert.equal(r.activeClimates[0].entity,'climate.a');assert.equal(r.missing.length,1);
});
