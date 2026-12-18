const assert=require('node:assert/strict'),test=require('node:test');
const W=require('./logic.js');
test('eight distinct writing tasks use only selected text',()=>{
 assert.equal(Object.keys(W.tasks).length,8);
 const outputs=Object.keys(W.tasks).map(k=>W.prompt(k,'当前素材'));
 assert.equal(new Set(outputs).size,8);
 outputs.forEach(x=>assert.ok(x.endsWith('当前素材\n--- 素材结束 ---')));
 assert.throws(()=>W.prompt('constructor','x'));assert.throws(()=>W.prompt('summary',' '));
});
test('extraction copies no more than three original sentences',()=>{
 const text='今天观察。明天记录。注意时间。计划用两个版本。结果 42。';
 const lines=W.extract(text).split('\n\n');
 assert.equal(lines.length,3);lines.forEach(x=>assert.ok(text.includes(x)));
 assert.ok(lines.some(x=>x.includes('42')));
});
test('compare includes missing and newly introduced numeric literals',()=>{
 assert.match(W.stats('共 4.5 点，-3%','共 4.5 点，2%'),/未出现 -3%.*新增数字 2%/);
 assert.match(W.stats('共 9 条','9 条'),/数字集合相同/);
});
test('archive ignores consent and rejects oversized or unknown task',()=>{
 const d={format:'CivicWrite/1',mode:'rewrite',source:'文',name:'随记',date:'2026-12-18',a:'a',b:'b',verdict:'我选 A',result:'文章',title:'结果',info:'示例'};
 assert.deepEqual(W.parse({...d,consent:true,key:'ignored'}),d);
 for(const extra of [{source:'a'.repeat(1801)},{mode:'__proto__'},{format:'x'},{a:null}])assert.throws(()=>W.parse({...d,...extra}));
});
