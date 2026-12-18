"use strict";
// All fixtures are invented. The fake DOM exercises the page state machine, not rendering.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const p = require("./core.js");
const read = file => fs.readFileSync(path.join(__dirname,file),"utf8");
const html = read("index.html"), script = read("app.js");
const fixture = (id, text, tags="", url="", date=new Date("2026-08-09T14:15:00.000Z")) =>
  p.note({...p.emptyDraft(),text,tags,url},null,date,()=>id);
const bookOf = (...notes) => ({...p.fresh(),notes});
const today = fixture("A","修复了封面上的露白","复盘 视觉");
const link = fixture("B","","阅读","https://example.org/?topic=AST");
const clone = data => JSON.parse(JSON.stringify(data));

test("模板中声明了脚本使用的全部控件，本页无网络请求和动态 HTML 插入",()=>{
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(ids.length,new Set(ids).size);
  for(const m of script.matchAll(/\$\("([^"]+)"\)/g))assert.ok(ids.includes(m[1]),m[1]);
  for(const m of html.matchAll(/(?:src|href)="([^"]+)"/g))assert.ok(!m[1].includes(":"),m[1]);
  assert.doesNotMatch(script,/\.innerHTML|document\.write\(|fetch\(|XMLHttpRequest|sendBeacon|insertAdjacentHTML/);
  assert.match(html,/connect-src 'none'/);
});

test("正文或网址可单独保存，标签去重，编辑保留日期和置顶",()=>{
  assert.deepEqual(p.parseTags("#灵感  JS，#js、＃灵感 ，了解"),["灵感","JS","了解"]);
  assert.equal(link.url,"https://example.org/?topic=AST");
  assert.throws(()=>fixture("a","   "));
  assert.throws(()=>fixture("a","内容","A".repeat(25)));
  assert.throws(()=>fixture("a","内容",Array.from({length:13},(_,i)=>i).join(" ")));
  const edit = p.note({...p.emptyDraft(),text:"改为手动裁切"},{...today,pinned:true},new Date("2026-08-12"));
  assert.equal(edit.id,today.id);
  assert.equal(edit.created,today.created);
  assert.equal(edit.day,today.day);
  assert.equal(edit.pinned,true);
  assert.notEqual(edit.updated,today.updated);
});

test("只允许显式 HTTP(S)，不将恶意输入解释成可导航对象",()=>{
  assert.equal(p.cleanURL(" HTTPS://EXAMPLE.org "), "https://example.org/");
  assert.equal(p.cleanURL("http://example.org"),"http://example.org/");
  for(const invalid of ["data:text/plain,abc","javascript:alert(1)","//example.org","file:///tmp/file",
      "https://name:pass@example.org/","http:relative","https:///example.org","https://example.org/\nnext","https://a b","ftp://example.org"])
    assert.throws(()=>p.cleanURL(invalid),undefined,invalid);
});

test("草稿及编辑关联完整回读，拒绝畸形档案、重复 ID 和过大数据",()=>{
  const data = {...bookOf(today,link),draft:{...p.emptyDraft(),text:"草稿\n下一行",edit:"A"}};
  assert.deepEqual(p.read(p.serialize(data)),data);
  for(const corrupt of [
    b=>{b.format="other";},b=>{b.notes.push({...link});},b=>{b.draft.edit="unknown";},
    b=>{b.notes[0].day="2026-02-30";},b=>{b.notes[0].created="2026-01-01";},
    b=>{b.notes[0].url="javascript:alert(1)";},b=>{b.notes[0].tags=["TAG","tag"];},
    b=>{b.notes[0].text="字".repeat(5001);},b=>{b.notes[1].url="";},b=>{b.notes[0].pinned=1;}
  ]){const copy=clone(data);corrupt(copy);assert.throws(()=>p.read(JSON.stringify(copy)));}
  assert.throws(()=>p.read("abc"));
  assert.throws(()=>p.read("字".repeat(Math.ceil(p.maxBytes/3))));
  assert.throws(()=>p.serialize(bookOf(...Array(2001).fill(today))));
});

test("同编号异文保留副本，重导不再增加，编辑关联跟随改号，本地草稿优先",()=>{
  const local=bookOf(today);
  const other={...bookOf({...today,text:"另一版"},link),draft:{...p.emptyDraft(),edit:"A",text:"正在修改"}};
  const plan=p.planMerge(local,other,()=>"copy-1");
  assert.equal(plan.copies,1);
  assert.equal(plan.added,2);
  assert.equal(plan.book.draft.edit,"copy-1");
  assert.equal(plan.book.notes[0].text,today.text);
  assert.equal(plan.book.notes[1].text,"另一版");
  assert.equal(other.notes[0].id,"A");
  assert.equal(local.notes.length,1);
  assert.equal(p.planMerge(plan.book,other).skip,2);
  local.draft.text="本机未保存";
  assert.equal(p.planMerge(local,other,()=>"copy-2").book.draft.text,"本机未保存");
});

test("重复内容去重时，草稿仍指向原条目",()=>{
  const incoming=bookOf({...today,id:"AA"});
  incoming.draft.edit="AA";
  const plan=p.planMerge(bookOf(today),incoming);
  assert.equal(plan.added,0);
  assert.equal(plan.book.draft.edit,"A");
});

test("日期回顾、标签、搜索和类型可组合，置顶在前",()=>{
  const pinned={...link,pinned:true};
  const notes=[today,pinned,fixture("C","样本","视觉","",new Date("2026-09-01"))];
  assert.equal(p.match(notes,{})[0].id,"B");
  assert.deepEqual(p.match(notes,{date:today.day,tag:"视觉",query:"封面"}),[today]);
  assert.equal(p.match(notes,{kind:"pinned",query:"ast"})[0].id,"B");
  assert.equal(p.match(notes,{kind:"links",query:"复盘"}).length,0);
  assert.equal(notes[0].id,"A");
});

test("提示词省略单独的网址字段，示例附标识，Markdown 把正文当代码保存",()=>{
  const note=fixture("x","~~~\n<img src=x onclick='x'>\n![](https://example.org/x.png)");
  const weekly=p.writing([link],true,false), diary=p.writing([today],false,true);
  assert.match(weekly,/周报/);
  assert.doesNotMatch(weekly,/example\.org/);
  assert.match(diary,/手记/);
  assert.match(diary,/虚构/);
  const md = p.markdown([note,link]);
  assert.ok(md.includes("~~~~text\n"+note.text+"\n~~~~"));
  assert.ok(md.includes("[打开收藏](<"+link.url+">)"));
});

function browser(seed=null){
  class Element{
    constructor(name){
      this.name=name;this.value=this.textContent="";this.children=[];
      this.attrs={};this.dataset={};this.classList={add(){},remove(){},toggle(){}};
    }
    addEventListener(event,fn){this["on"+event]=fn;}
    append(...args){this.children.push(...args);}
    replaceChildren(...args){this.children=args;}
    setAttribute(k,v){this.attrs[k]=v;}
    click(){if(!this.disabled)this.onclick?.();}
    focus(){}
    select(){}
    remove(){}
    close(){this.open=false;}
    showModal(){this.open=true;}
  }
  const dom = Object.fromEntries([...html.matchAll(/ id="([^"]+)"/g)].map(m=>[m[1],new Element(m[1])]));
  const document = {createElement:name=>new Element(name),getElementById:k=>dom[k],querySelectorAll:()=>[],
                   body:new Element("body"),addEventListener(){}};
  let storage=seed;
  const ctx={document, PocketBook:p,window:new Element("window"),setTimeout:()=>123,clearTimeout(){},
    localStorage:{getItem:()=>storage,setItem:(_,value)=>{storage=value;}},navigator:{}};
  vm.runInNewContext(script,ctx);
  return {dom,ctx,get:()=>storage,save:()=>dom.writer.onsubmit({preventDefault(){}})};
}
test("页面可保存草稿、重开、提交、切换示例且不混入备份",()=>{
  const initial=browser(), el=initial.dom;
  assert.equal(el.list.children.length,3);
  assert.equal(initial.get(),null);
  el.text.value="新的小事";
  el.writer.oninput();
  initial.ctx.window.onpagehide();
  const next=browser(initial.get()), ui=next.dom;
  assert.equal(ui.text.value,"新的小事");
  next.save();
  assert.equal(p.read(next.get()).notes.length,1);
  assert.equal(ui.list.children.length,1);
  ui.choose.click();ui.weekly.click();
  assert.ok(ui.prompt.open);
  assert.match(ui.result.value,/新的小事/);
  ui.examples.click();
  assert.equal(ui.list.children.length,3);
  assert.ok(ui.weekly.disabled);
  ui.choose.click();ui.journal.click();
  assert.doesNotMatch(ui.result.value,/新的小事/);
  assert.match(ui.result.value,/虚构示例/);
  assert.equal(p.read(next.get()).notes.length,1);
});
test("导入先预览，合并不立即覆盖，替换必须再次确认",async ()=>{
  const local=browser(p.serialize(bookOf(today))), ui=local.dom;
  const e={target:{files:[{size:250,text:async()=>p.serialize(bookOf(link))}]}};
  await ui.file.onchange(e);
  assert.ok(ui.preview.open);
  assert.equal(p.read(local.get()).notes.length,1);
  ui.merge.click();
  assert.equal(p.read(local.get()).notes.length,2);
  await ui.file.onchange(e);
  ui.replace.click();
  assert.equal(p.read(local.get()).notes.length,2);
  ui.replace.click();
  assert.deepEqual(p.read(local.get()).notes,[link]);
});
test("浏览器已有损坏存档或出现并行改动时不覆盖原存档",()=>{
  const corrupt=browser("broken");
  corrupt.dom.text.value="本机新记录";corrupt.save();
  assert.equal(corrupt.get(),"broken");
  const moved=browser();
  moved.ctx.window.onstorage({key:"civiclens:pocket:v1",newValue:"elsewhere"});
  moved.dom.text.value="写入冲突";moved.save();
  assert.equal(moved.get(),null);
  assert.match(moved.dom.persist.textContent,/其他更改/);
});
