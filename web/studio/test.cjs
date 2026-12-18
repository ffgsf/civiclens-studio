/* Run with node --test test.cjs. No browser, npm packages or API account required. */
const test=require("node:test");
const assert=require("node:assert/strict");
const J=require("./story.js");
const fs=require("node:fs");
const path=require("node:path");
const fixture=()=>({...J.EXAMPLE,shots:J.make(J.EXAMPLE),format:"JingXu/1",position:12});

test("拆镜保留成对引号、连续标点和小数，过滤空行",()=>{
  assert.deepEqual(J.segment("他说：“等一等！”\r\n\r\n天亮了吗？\n等了 2.5 秒。"),["他说：“等一等！”","天亮了吗？","等了 2.5 秒。"]);
  assert.throws(()=>J.make({...J.EXAMPLE,script:" \n.。"}));
  assert.throws(()=>J.make({...J.EXAMPLE,script:"光。".repeat(161)}));
});
test("长句按 Unicode 码点切分，镜头长度有界",()=>{
  const text="你好世界，今天清晨的江面🌊笼罩在薄雾里，河边有几只白色的小鸟飞过。".repeat(12);
  const parts=J.segment(text);
  assert.equal(parts.join(""),text);
  for(const part of parts)assert.ok(Array.from(part).length<=28);
  assert.equal(J.units("光",7),15);
  assert.equal(J.units("光".repeat(100),2),180);
  assert.ok(J.units("今天清晨的江面笼罩在薄雾里",3)>J.units("今天清晨的江面笼罩在薄雾里",6));
});
test("四种风格都能生成有效工程并完成 JSON 往返",()=>{
  for(const style of J.STYLES){
    const p={...fixture(),style};p.shots=J.make(p);
    assert.equal(p.shots.length,6);
    assert.ok(p.shots.every(s=>s.prompt.includes(style)&&s.prompt.includes(s.text)));
    assert.deepEqual(J.validate(JSON.parse(JSON.stringify(p))),p);
  }
});
test("改时长后字幕、播放头与出入点严格相接",()=>{
  const {shots}=fixture();
  shots[0].duration=37;shots[1].duration=5;
  const {spans,total}=J.times(shots);
  assert.equal(J.locate(spans,36).i,0);
  assert.equal(J.locate(spans,37).i,1);
  assert.equal(J.locate(spans,total).i,shots.length-1);
  assert.equal(J.clock(36615,true),"01:01:01,500");
  const captions=J.srt(shots);
  assert.ok(captions.includes("00:00:03,700 --> 00:00:04,200"));
  const limits=captions.split("\r\n\r\n").map(x=>x.split("\r\n")[1].split(" --> "));
  limits.slice(1).forEach(([start],i)=>assert.equal(start,limits[i][1]));
  assert.equal(limits.at(-1)[1],J.clock(total,true));
});
test("字幕预览和 SRT 共用断行，避免在行首留下逗号",()=>{
  const text="清晨第一班列车，穿过一座很长很长的高架桥。";
  const display=J.caption(text);
  assert.ok(display.split("\n").every(line=>Array.from(line).length<=18&&!line.startsWith("，")));
  assert.ok(J.srt([{duration:56,text}]).includes(display.replace(/\n/g,"\r\n")));
});
test("CSV 输出 UTF-8 BOM，处理双引号和表格公式前缀",()=>{
  const {shots}=fixture();
  shots[1].text='  =SUM("A","B")';
  assert.ok(J.csv(shots).startsWith("\ufeff"));
  assert.ok(J.csv(shots).includes('"\u0027  =SUM(""A"",""B"")"'));
});
test("读档拒绝越界字段和损坏的工程，播放位置收敛到时间线",()=>{
  for(const change of [p=>p.format="x",p=>p.shots=[],p=>p.shots[0].duration=1,p=>p.shots[0].text="",p=>p.style="x",p=>p.ratio="4:3",p=>p.speed=1]){
    const data=fixture();change(data);assert.throws(()=>J.validate(data));
  }
  const p=fixture();p.position=1e5;
  assert.equal(J.validate(p).position,J.times(p.shots).total);
});
test("界面引用的控件均存在，静态页面不加载外部资源",()=>{
  const source=filename=>fs.readFileSync(path.join(__dirname,filename),"utf8");
  const code=source("studio.js"),html=source("index.html");
  for(const [,id] of code.matchAll(/\$\("(\w+)"\)/g))
    assert.ok((html+code).includes('id="'+id+'"'),id);
  for(const [,file] of html.matchAll(/(?:src|href)="([^"]+)"/g)){
    if(file==="../index.html")continue;
    assert.ok(fs.existsSync(path.join(__dirname,file)),file);
  }
  assert.ok(!(/\bfetch\(|XMLHttpRequest|sendBeacon\(/.test(code+source("story.js"))));
});
