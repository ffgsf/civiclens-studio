const M=require('./memory.js');
const assert=require('node:assert/strict');
const test=require('node:test');
test('发信期间无法答题，允许重复信号',()=>{
 const s=M.fresh();assert.ok(M.begin(s,()=>.42));
 assert.deepEqual(s.seq,[1,1]);assert.equal(M.pick(s,1),false);
 assert.equal(M.begin(s),false);M.listen(s);M.pick(s,1);assert.equal(s.phase,'input');
 M.pick(s,1);assert.equal(s.phase,'pass');assert.equal(s.best,1);
 M.begin(s,()=>.99);assert.deepEqual(s.seq,[1,1,3]);
});
test('重播只重置本轮输入，切走后不能被旧回调恢复',()=>{
 const s=M.fresh();M.begin(s,()=>.65);M.listen(s);M.pick(s,2);
 M.replay(s);assert.equal(s.cursor,0);assert.deepEqual(s.seq,[2,2]);
 M.pause(s);assert.equal(s.phase,'paused');assert.equal(M.listen(s),false);
 assert.ok(M.replay(s));assert.equal(M.replay(s),false);M.listen(s);assert.equal(s.phase,'input');
});
test('答错不增加最高纪录，重新开始保留纪录',()=>{
 const s=M.fresh(5);M.begin(s,()=>0);M.listen(s);
 for(const n of [-1,4,.3,'0',NaN])assert.equal(M.pick(s,n),false);
 M.pick(s,2);assert.equal(s.phase,'lost');assert.equal(s.best,5);
 assert.equal(M.pick(s,0),false);assert.equal(M.replay(s),false);M.begin(s,()=>.98);
 assert.deepEqual(s.seq,[3,3]);assert.equal(s.best,5);
});
test('每轮仅延长一格，完整打通十二轮',()=>{
 const s=M.fresh();
 for(let i=1;i<=12;i++){
  const prior=[...s.seq];M.begin(s);assert.deepEqual(s.seq.slice(0,prior.length),prior);assert.equal(s.seq.length,i+1);
  M.listen(s);for(const n of s.seq)M.pick(s,n);
  assert.equal(s.best,i);assert.equal(s.phase,i===12?'win':'pass');
 }
 M.begin(s);assert.equal(s.seq.length,2);assert.equal(s.best,12);
});
test('损坏的存储值回到零',()=>{
 for(const value of [99,-2,NaN,3.4,'3',null])assert.equal(M.fresh(value).best,0)
});
