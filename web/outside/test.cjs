"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const F = require("./forecast");
const read = f => fs.readFileSync(path.join(__dirname,f),"utf8");

test("预报和搜索地址固定，城市坐标和名称按参数编码",()=>{
  assert.equal(F.CITIES.length,34);
  const u = new URL(F.forecastURL(F.CITIES[0]));
  assert.equal(u.origin,"https://api.open-meteo.com");
  assert.equal(u.searchParams.get("latitude"),"24.4800");
  assert.equal(u.searchParams.get("forecast_days"),"7");
  assert.equal(u.searchParams.get("timezone"),"auto");
  assert.ok(!u.searchParams.has("apikey"));
  const q=new URL(F.searchURL("泉州 &count=18"));
  assert.equal(q.origin,"https://geocoding-api.open-meteo.com");
  assert.equal(q.searchParams.get("name"),"泉州 &count=18");
  assert.equal(q.searchParams.get("count"),"6");
  assert.throws(()=>F.searchURL(" "));
  assert.throws(()=>F.forecastURL({...F.CITIES[0],lon:200}));
  const a={name:"福建",latitude:26,longitude:118,admin1:"福建",country:"中国"};
  assert.deepEqual(F.locations({results:[null,a,{...a,latitude:91}]}),
    [{name:"福建",lat:26,lon:118,region:"中国"}]);
});

test("离线样本稳定，偏好、日照和获取时间会影响候选时段",()=>{
  const {days,zone}=F.normalize(F.sample());
  assert.equal(zone,"Asia/Shanghai");
  assert.equal(days.length,7);
  assert.equal(days[6].date,"2026-05-17");
  const first=F.suggest(days[0]);
  assert.equal(first.photo.hour,6);
  assert.equal(first.walk.hour,7);
  assert.equal(F.period(6),"06:00–07:00");
  assert.deepEqual(F.suggest(days[3]),{photo:null,walk:null});
  assert.deepEqual(F.suggest(days[0],"any","2026-05-11 20:00"),{photo:null,walk:null});
  assert.deepEqual(F.suggest({...days[0],rise:null}),{photo:null,walk:null});
  for(const d of days)for(const pref of ["any","am","pm"]){
    assert.equal(d.hours.length,24);
    const p=F.suggest(d,pref,d.date+" 08:01");
    for(const s of [p.photo,p.walk].filter(Boolean)){
      assert.ok(s.hour>=9&&s.hour<=20);
      assert.ok(s.hour*60>=d.rise&&(s.hour+1)*60<=d.set);
      if(pref==="am")assert.ok(s.hour<12);
      if(pref==="pm")assert.ok(s.hour>=12);
    }
  }
});

test("概率取结束整点。缺测、强风和雨雪均跳过，日期和极值异常拒绝",()=>{
  const raw=F.sample(), {hourly:h}=raw;
  h.precipitation_probability.fill(null,0,24);
  assert.equal(F.suggest(F.normalize(raw).days[0]).walk,null);
  h.precipitation_probability[8]=49;
  assert.equal(F.suggest(F.normalize(raw).days[0]).walk.hour,7);
  h.precipitation_probability[8]=50;
  assert.equal(F.suggest(F.normalize(raw).days[0]).walk,null);
  h.precipitation_probability[8]=0;
  h.wind_speed_10m[7]=27;
  assert.equal(F.suggest(F.normalize(raw).days[0]).walk,null);
  h.wind_speed_10m[7]=26;
  h.weather_code[8]=71;
  assert.equal(F.suggest(F.normalize(raw).days[0]).walk,null);
  assert.equal(F.value(null,"%"),"—");
  assert.equal(F.weather(71)[0],"雪");
  for(const edit of [
    r=>r.hourly.time.pop(), r=>r.hourly.time[4]="2026-05-11T06:00",
    r=>r.daily.time[1]="2026-02-31", r=>r.daily.sunrise[6]="2026-05-17T28:01",
    r=>r.utc_offset_seconds=64000,r=>r.daily.temperature_2m_min[1]=30,
    r=>r.hourly.temperature_2m[60]="26",r=>r.hourly.cloud_cover[44]=101
  ]){
    const bad=F.sample();edit(bad);assert.throws(()=>F.normalize(bad));
  }
});

test("本地时间与时差的跨日、半小时处理",()=>{
  const epoch=Date.parse("2026-05-10T20:30:00Z");
  assert.equal(F.localStamp(epoch,28800),"2026-05-11 04:30");
  assert.equal(F.localStamp(epoch,-10800),"2026-05-10 17:30");
  assert.equal(F.offsetName(-12600),"UTC−03:30");
  assert.equal(F.offsetName(20700),"UTC+05:45");
});

test("存档按字段白名单重建，嵌套多余信息不转存",()=>{
  const original=F.fresh();
  original.raw.timezone="bad";
  assert.deepEqual(F.validate(original),F.fresh());
  const a={...F.fresh(),source:"forecast",extra:"ignore",index:2,interest:"老街",fetched:Date.now(),preference:"pm",mode:"prompt"};
  a.raw.extra=true;a.raw.daily.unknown="bad";
  const saved=F.validate(a);
  assert.equal(saved.extra,undefined);
  assert.equal(saved.raw.daily.unknown,undefined);
  assert.equal(saved.raw.extra,undefined);
  assert.equal(saved.index,2);
  assert.equal(saved.interest,"老街");
  assert.ok(saved.credit.includes("CC BY 4.0"));
  assert.deepEqual(F.validate(JSON.parse(JSON.stringify(saved))),saved);
  for(const patch of [{format:"Other"},{source:"custom"},{interest:"x".repeat(141)},{index:7},
                     {hour:-1},{preference:"all"},{mode:"write"},{fetched:"now"},{place:{}}]){
    assert.throws(()=>F.validate({...a,...patch}));
  }
});

test("输出保留快照、归属和室内备选，共用场次只列一次",()=>{
  const inDemo=F.fresh();
  const day=F.normalize(inDemo.raw).days[0];
  const pick=F.suggest(day);
  const args={...inDemo,day,picks:{walk:pick.photo,photo:pick.photo},offset:28800};
  const plan=F.compose(args,"plan");
  assert.ok(plan.includes("虚构示例"));
  assert.ok(plan.includes("拍照和散步"));
  assert.equal((plan.match(/06:00/g)||[]).length,1);
  const output=F.compose({...args,picks:{},source:"forecast",snapshot:true,stamp:"2026-05-11 08:30",interest:"早点铺"},"prompt");
  for(const word of ["存档快照","4 镜头","室内","早点铺","Open-Meteo","GeoNames","CC BY 4.0"])assert.ok(output.includes(word));
});

test("所有页面资源在同目录，主界面不依赖网络",()=>{
  const html=read("index.html");
  for(const m of html.matchAll(/<(?:script|link) [^>]*?(?:src|href)="([^"]+)"/g)) {
    assert.ok(!m[1].includes("/"));assert.ok(read(m[1]).length);
  }
  assert.ok(read("bay.svg").includes('viewBox="0 0 1040 330"'));
  assert.ok(html.includes('../index.html')&&html.includes('../tools.html'));
  assert.doesNotMatch(read("outside.js"),/geolocation|eval\(/);
});

// A small DOM adapter keeps the test offline and dependency-free. It exercises
// JS events, not browser layout or actual OS clipboard/download dialogs.
function browser(saved){
  class El{
    constructor(){this.dataset={};this.children=[];this.attrs={};this.classList={toggle(){}};this.value="";}
    querySelectorAll(){return this.children;}
    setAttribute(k,v){this.attrs[k]=v;}
    append(el){this.children.push(el);}
    replaceChildren(...nodes){this.children=nodes;}
    click(){return this.onclick?.();}
    remove(){}
    focus(){}
    select(){this.selected=true;}
  }
  const nodes={};
  for(const m of read("index.html").matchAll(/\bid="([^"]+)"/g))nodes[m[1]]=new El();
  nodes.chart.parentElement=new El();
  for(const [id,keys] of [["pref",["any","am","pm"]],["mode",["plan","prompt"]]]) {
    for(const k of keys){const item=new El();item.dataset.key=k;nodes[id].append(item);}
  }
  const requests=[];
  let copied="",store=saved,blob;
  const ctx={
    window:{Outside:F},document:{getElementById:id=>nodes[id],querySelectorAll:()=>[],createElement:()=>new El(),body:new El()},
    localStorage:{getItem:()=>store,setItem:(k,v)=>{store=v;}},
    navigator:{clipboard:{writeText:v=>{copied=v;}}},
    fetch:(url,opt)=>new Promise(resolve=>requests.push({url,opt,resolve})),
    Blob,URL:{createObjectURL:b=>{blob=b;return "blob:sample";},revokeObjectURL(){}},
    AbortController,setTimeout:()=>1,clearTimeout(){}
  };
  vm.runInNewContext(read("outside.js"),ctx);
  return {nodes,requests,archive:()=>blob.text(),load:value=>nodes.file.onchange({target:{files:[new Blob([value])]}}),
    saved:()=>store,copied:()=>copied};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test("模拟切换天数、偏好、提示词、时刻、复制与 JSON 存读",async()=>{
  const app=browser(),d=app.nodes;
  assert.equal(app.requests.length,0);
  assert.equal(d.days.children.length,7);
  d.days.children[3].click();
  assert.ok(d.photo.textContent.includes("没有匹配"));
  d.pref.children[2].click();d.mode.children[1].click();
  d.interest.oninput({target:{value:"一条巷子"}});
  d.hour.oninput({target:{value:"14"}});
  assert.equal(d.hourLabel.textContent,"14:00");
  await d.copy.click();
  assert.ok(app.copied().includes("一条巷子"));
  d.save.click();const file=await app.archive();
  d.demo.click();await app.load(file);
  assert.equal(d.output.value,app.copied());
  assert.equal(browser(app.saved()).nodes.output.value,app.copied());
  await app.load("not json");assert.equal(d.output.value,app.copied());
  assert.equal(app.requests.length,0);
});

test("模拟联网与断网，存档回放不额外请求，旧请求不覆盖示例",async()=>{
  const app=browser(),d=app.nodes;
  d.place.value="1";d.forecast.click();
  assert.equal(app.requests.length,1);
  const first=app.requests[0];
  assert.equal(first.opt.credentials,"omit");
  first.resolve({ok:true,json:async()=>F.sample()});await tick();
  assert.equal(d.city.textContent,"上海");assert.equal(d.source.textContent,"联网预报");
  const restored=browser(app.saved());
  assert.equal(restored.requests.length,0);
  assert.equal(restored.nodes.source.textContent,"存档快照");
  d.forecast.click();app.requests[1].resolve({ok:false});await tick();
  assert.equal(d.city.textContent,"上海");assert.ok(d.notice.textContent.includes("未替换"));
  d.forecast.click();d.demo.click();
  assert.equal(app.requests[2].opt.signal.aborted,true);
  app.requests[2].resolve({ok:true,json:async()=>F.sample()});await tick();
  assert.equal(d.city.textContent,"厦门");
  assert.equal(d.source.textContent,"虚构示例");
});
