const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const c=require('./palette.js');
const rgba=rows=>new Uint8ClampedArray(rows.flat());
const red=[255,0,0,255],blue=[0,0,255,255],clear=[0,255,0,0];
const colors=c.extract(rgba([red,red,red,blue,clear]));
const file={format:'CivicPalette/1',colors,focus:1,ink:'black',style:0,source:'photo'};
test('A one-color image produces one entry. Fully transparent images are rejected.',()=>{
  assert.deepEqual(c.extract(rgba([red,red,clear])),[{hex:'#FF0000',count:2}]);
  assert.throws(()=>c.extract(rgba([clear,clear])));
});
test('Transparent pixels are excluded. Exact areas are preserved for solid colors.',()=>{
  assert.deepEqual(colors,[{hex:'#FF0000',count:3},{hex:'#0000FF',count:1}]);
  assert.equal(c.percent(colors[0],colors),'75.0%');
  assert.equal(c.percent(colors[1],colors),'25.0%');
  assert.equal(c.extract(rgba([[1,2,3,127],[3,4,5,128]]))[0].hex,'#030405');
});
test('Multi-tone input yields deterministic area-sorted colors with no missing pixels.',()=>{
  const grid=rgba(Array.from({length:160*160},(_,i)=>[i%256,Math.floor(i/160),i*73%256,255]));
  const rows=c.extract(grid);
  assert.equal(rows.length,5);
  assert.deepEqual(rows,c.extract(grid));
  assert.equal(rows.reduce((n,x)=>n+x.count,0),160*160);
  assert.ok(rows.every((x,i)=>/^#[0-9A-F]{6}$/.test(x.hex)&&(!i||rows[i-1].count>=x.count)));
});
test('WCAG black, white and primary luminance and symmetric contrast match reference values.',()=>{
  assert.equal(c.luminance('#000000'),0);
  assert.equal(c.luminance('#FFFFFF'),1);
  assert.equal(c.luminance('#FF0000'),.2126);
  assert.equal(c.ratio('#FFFFFF','#000000'),21);
  assert.equal(c.ratio('#AAAAAA','#AAAAAA'),1);
  assert.equal(c.ratio('#778899','#123456'),c.ratio('#123456','#778899'));
});
test('Raw WCAG thresholds are used without rounding up.',()=>{
  assert.equal(c.grade(2.999),'普通文字 未达 AA　大字 未达 AA');
  assert.equal(c.grade(3),'普通文字 未达 AA　大字 AA');
  assert.equal(c.grade(4.49999),'普通文字 未达 AA　大字 AA');
  assert.equal(c.grade(4.5),'普通文字 AA　大字 AAA');
  assert.equal(c.grade(7),'普通文字 AAA　大字 AAA');
  assert.ok(c.ratio('#777777','#ffffff')<4.5);
  assert.ok(c.ratio('#767676','#ffffff')>4.5);
});
test('CSS and prompt describe the same five or fewer colors.',()=>{
  assert.equal(c.css(colors),':root {\n  --tone-1: #FF0000;\n  --tone-2: #0000FF;\n}\n');
  const prompt=c.prompt(colors,'水彩插画',1);
  assert.match(prompt,/水彩插画/);
  assert.match(prompt,/75\.0%/);
  assert.match(prompt,/靛蓝 #0000FF 为视觉焦点/);
});
test('A saved palette round trips without source image, file path or metadata.',()=>{
  assert.deepEqual(c.parse(JSON.stringify(file)),file);
  assert.deepEqual(c.parse(JSON.stringify({...file,ink:'#0000FF'})).ink,'#0000FF');
  for(const fields of [{format:'other'},{filename:'image.png'},{image:'data:example'},{focus:2},
    {focus:'0'},{ink:'red'},{source:'unexpected'},{style:-1},{style:4},{colors:[]},
    {colors:Array(6).fill(colors[0])},{colors:[{hex:'#123456',count:25601}]},
    {colors:[{hex:'#ffffff',count:-1}]},{colors:[{hex:'#ffffff',count:.1}]},
    {colors:[{hex:'red',count:1}]},{colors:[{hex:'#123456',count:1,path:'unused'}]}]){
    assert.throws(()=>c.parse(JSON.stringify({...file,...fields})));
  }
  for(const raw of ['{','true','null','[]'])assert.throws(()=>c.parse(raw));
});
test('No network client, browser storage or external resource is used. The local example exists.',()=>{
  const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8');
  const js=read('palette.js'), html=read('index.html');
  assert.doesNotMatch(js,/fetch\(|XMLHttpRequest|sendBeacon|WebSocket|localStorage|sessionStorage|indexedDB/);
  assert.doesNotMatch(html,/(?:href|src)="(?:https?:|\/\/)/);
  assert.ok(read('../studio/morning.svg').includes('<svg'));
  for(const match of js.matchAll(/el\('([^']+)'\)/g))assert.ok(html.includes('id="'+match[1]+'"'));
});
