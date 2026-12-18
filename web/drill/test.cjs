const test=require('node:test'),assert=require('node:assert/strict');
const D=require('./lesson.js'), W=require('../write/logic.js');
const encode=s=>JSON.stringify({schema:1,...s});
test('每题都有可定位的唯一证据',()=>{
 assert.equal(new Set(D.cases.map(c=>c.id)).size,D.cases.length);
 assert.ok(D.cases.length>=8);
 for(const c of D.cases){
  assert.match(c.id,/^[a-z]+$/);assert.ok(['a','b'].includes(c.key));
  assert.ok(c.a&&c.b&&c.source&&c.rule&&c.why&&c.quote);
  assert.notEqual(c.a,c.b);assert.equal(c.source.split(c.quote).length,2);
  assert.ok(D.challenge(c).endsWith(c.source));assert.ok(!D.challenge(c).includes(c.why));
 }
});
test('数字不变会通过数字检查，即使米变成了步',()=>{
 const c=D.find('walk');assert.match(W.stats(c.source,c.a),/数字集合相同/);
 assert.match(W.stats(c.source,c.b),/数字集合相同/);assert.equal(c.key,'b');
});
test('刷新保留当前题和首次答案，订正后清除待重练标记',()=>{
 let s=D.restore(null);D.choose(s,'walk','a');s=D.restore(encode(s));
 assert.deepEqual(D.report(s).missed,['walk']);
 D.choose(s,'walk','b');D.choose(s,'film','a');s=D.restore(encode(s));
 assert.equal(s.at,'film');assert.equal(D.report(s).first,1);assert.equal(D.report(s).done,2);
 assert.deepEqual(D.report(s).missed,[]);assert.deepEqual(s.answers.walk,{first:'a',last:'b'});
});
test('所有题完成后重复选择不增加题数',()=>{
 const s=D.restore(null);
 for(const c of D.cases){D.choose(s,c.id,c.key);D.choose(s,c.id,c.key)}
 const n=D.cases.length;
 assert.deepEqual(D.report(s),{done:n,first:n,missed:[],left:[]});
});
test('忽略未知答题结构、非法选项和伪造的题号',()=>{
 for(const x of ['',null,'{', '[]','{"schema":2,"at":"film"}',encode({at:'constructor',answers:{walk:{first:'x',last:'b'}}})])
  assert.deepEqual(D.restore(x),{at:'walk',answers:{}});
 assert.throws(()=>D.choose(D.restore(null),'__proto__','b'));assert.throws(()=>D.choose(D.restore(null),'walk','x'));
 assert.equal(D.find('<img src=x>'),undefined);
});
test('浏览器存储仅还原预期字段',()=>{
 const s=D.restore(encode({at:'film',rawText:'示例',answers:{film:{first:'b',last:'a',note:'示例'},random:{first:'a',last:'a'}}}));
 assert.equal(JSON.stringify(s).includes('示例'),false);assert.deepEqual(Object.keys(s.answers),['film']);
});
