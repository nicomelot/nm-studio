const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../nm_bridge/nm-floorplan-card.js'),'utf8');
const ctx=vm.createContext({HTMLElement:class{},customElements:{get:()=>true}});vm.runInContext(source,ctx);
test('fit respects both desktop and mobile viewport dimensions and preserves image proportions',()=>{
 for(const [w,h,r] of [[1500,800,1.2],[360,600,1.2],[800,500,.7]]){const s=ctx.nmFit(w,h,r,1);assert.ok(s.width<=w+.001);assert.ok(s.height<=h+.001);assert.ok(Math.abs(s.width/s.height-r)<.0001);assert.equal(ctx.nmFit(w,h,r,2).width,s.width*2)}
});
test('popup labels and notes are escaped and no service is invoked by opening a point',()=>{assert.equal(vm.runInContext('nmEscape("<img onerror=bad> & \\\"x\\\"")',ctx),'&lt;img onerror=bad&gt; &amp; &quot;x&quot;');assert.ok(!source.includes('callService'));assert.ok(source.includes('hass-more-info'));});

test('legacy YAML y converted to true is recovered without moving valid coordinates',()=>{
 const p=ctx.nmPoint({x:40,true:6.75,label:'Bagno'});assert.equal(p.y,6.75);assert.equal(p.x,40);
 assert.equal(ctx.nmPoint({x:40,y:10,true:6.75}).y,10);
 for(const point of [{x:1},{x:1,y:null},{x:101,y:20},{x:1,y:'20'},{x:1,y:NaN}])assert.throws(()=>ctx.nmPoint(point),/Coordinate/);
});
test('floorplan viewport follows image proportions instead of leaving a full-screen void',()=>{
 const h=ctx.nmViewHeight(360,650,1.33);assert.ok(h<300);assert.ok(h>=160);
 assert.equal(ctx.nmViewHeight(360,400,.4),400);
});

test('device pins open controls directly while network and unbound points retain their sheet',()=>{
 for(const entity of ['light.spots','cover.bedroom','climate.living','fan.ventilation','sensor.temperature']){
  assert.equal(ctx.nmDirectControl({entity,network:{},technical:{},notes:'Nota dispositivo'}),true);
 }
 for(const point of [{},{entity:''},{entity:'sensor.port',network:{entity:'binary_sensor.port'}},{entity:'switch.port',network:{simulation:'up'}},{entity:'switch.port',technical:{switch:'Core'}}])assert.equal(ctx.nmDirectControl(point),false);
});
test('one device selection dispatches one HA detail event without showing the intermediate dialog',()=>{
 const events=[];let closes=0;
 const dialog={close(){closes++},showModal(){throw Error('Intermediate popup must not open')},set innerHTML(value){throw Error('Intermediate content must not render')}};
 class Element{attachShadow(){this.shadowRoot={querySelector:()=>dialog}}dispatchEvent(event){events.push(event)}}
 const c=vm.createContext({HTMLElement:Element,CustomEvent:class{constructor(type,options){this.type=type;Object.assign(this,options)}},customElements:{get:()=>true}});
 vm.runInContext(source,c);const Card=vm.runInContext('NMFloorplanCard',c),card=new Card();
 card.config={points:[{entity:'cover.bedroom',label:'Tapparella camera'}]};
 card.openPoint(0);assert.equal(events.length,1);assert.equal(events[0].type,'hass-more-info');assert.equal(events[0].detail.entityId,'cover.bedroom');assert.equal(events[0].bubbles,true);assert.equal(events[0].composed,true);assert.equal(closes,1);
 card.openPoint(99);assert.equal(events.length,1);
});
