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
