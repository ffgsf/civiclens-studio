const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const {calculate,tip}=vm.runInNewContext(read('optics.js')+'\n'+read('camera.js')+'\nCamera');
const baseline={scene:0,ap:4,sh:4,iso:2,far:false};
const shot=changes=>calculate({...baseline,...changes});
test('初始值、整档快门、ISO 增益和光学曝光分开计算',()=>{
 assert.equal(shot({}).stops,0);
 assert.equal(shot({sh:5}).stops,-1);
 const t=shot({sh:5,iso:3});
 assert.equal(t.stops,0);assert.equal(t.opticalFactor,.5);assert.equal(t.isoGainFactor,2);
 assert.equal(shot({sh:5}).nearest,3);
 assert.equal(shot({sh:5}).trail,shot({}).trail/2);
});
test('大光圈景深变浅；无穷远以 null 表示',()=>{
 const wide=shot({ap:0}),small=shot({ap:7});
 assert(wide.blur>small.blur&&wide.farLimitM<small.farLimitM);
 assert.equal(shot({ap:7,far:true}).farLimitM,null);
});
test('所有可选组合的亮度、散焦、拖影和补偿范围有效',()=>{
 for(let scene=0;scene<=1;scene++)for(let ap=0;ap<8;ap++)for(let sh=0;sh<8;sh++)
 for(let iso=0;iso<7;iso++)for(const far of [true,false]){
  const c=shot({scene,ap,sh,iso,far});
  assert(Number.isFinite(c.stops)&&c.blur>=0&&c.trail>0&&c.nearest>=0&&c.nearest<=6);
 }
});
test('两个场景都能过三关，焦点错或太暗时不通过',()=>{
 for(const scene of [0,1]){
  for(const [task,ap,sh,iso,far] of [[0,3,6,3,false],[1,6,1,1,false],[2,2,5,1,true]]){
   const c=shot({scene,ap,sh,iso,far});
   assert.equal(tip(task,far,c),'');assert(tip(task,!far,c));
   assert(tip(task,far,shot({scene,ap,sh,iso:0,far})));
  }
 }
});
test('外站只用明确的链接，站内脚本和样式来自本地',()=>{
 for(const file of ['index.html','guide.html','ai.html','explore.html']){
  const html=read(file);
  for(const [tag] of html.matchAll(/<a [^>]*href="https:[^>]+>/g)){
   assert.match(tag,/rel="noopener noreferrer"/);
  }
  assert(!/<(?:iframe|script|img|link)[^>]+(?:src|href)="(?:https?:)?\/\//i.test(html));
 }
});
