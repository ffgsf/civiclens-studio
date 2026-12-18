const assert=require('node:assert/strict'),test=require('node:test'),V=require('./voyage.js');
const fixed=()=>.34;
function row(g,dt,mail,rock){
  g.rows=[{at:g.time+dt,mail,rocks:[rock],resolved:false}];
  g.next=65;
}
test('航道边界、无效输入与船速上限',()=>{
  const g=V.start(fixed);V.steer(g,7);V.steer(g,NaN);assert.equal(g.target,4);
  V.tick(g,.1);assert.ok(g.x>2&&g.x<3);
  V.steer(g,-1);V.tick(g,.6);assert.equal(g.x,0);
});
test('每一封信只触发一次，连收奖励有上限',()=>{
  const g=V.start(fixed);
  for(let i=0;i<7;i++){
    row(g,.1,2,0);V.tick(g,.1);
    const score=g.score;V.tick(g,.05);assert.equal(g.score,score);
  }
  assert.equal(g.score,110);assert.equal(g.caught,7);assert.equal(g.bestStreak,7);
  row(g,.1,3,0);V.tick(g,.1);assert.equal(g.streak,0);assert.equal(g.score,110);
});
test('碰礁会中断连收，得分最低为 0',()=>{
  const g=V.start(fixed);
  row(g,.1,2,0);V.tick(g,.1);
  row(g,.1,1,2);V.tick(g,.1);
  assert.equal(g.score,0);assert.equal(g.streak,0);assert.equal(g.hits,1);
});
test('暂停时拒绝移动与推进时间，结束后成绩锁定',()=>{
  const g=V.start(fixed);V.pause(g);const copy=structuredClone(g);
  V.tick(g,75);V.steer(g,4);assert.deepEqual(g,copy);
  V.pause(g);V.tick(g,65,fixed);assert.equal(g.mode,'done');assert.equal(g.time,60);
  V.pause(g);const done=structuredClone(g);V.tick(g,2);assert.deepEqual(g,done);
});
test('跨越多个相遇点时，成绩与逐帧运行一致',()=>{
  for(const random of [0,.26,.54,.97]){
    const rng=()=>random;
    const slow=V.start(rng),fast=V.start(rng);
    V.steer(slow,3);V.steer(fast,3);
    for(let i=0;i<3602;i++)V.tick(slow,1/60,rng);
    V.tick(fast,60,rng);
    for(const k of ['score','hits','caught','mode','streak'])assert.equal(slow[k],fast[k]);
  }
});
test('信件与礁石互斥，每个相邻目标都可抵达',()=>{
  let seed=43;const rng=()=>((seed=seed*16807%2147483647)-1)/2147483646;
  const g=V.start(rng);let n=0;
  while(g.mode==='sailing'){
    const item=g.rows.find(r=>!r.resolved);
    if(!item){V.tick(g,60,rng);break}
    assert.ok(!item.rocks.includes(item.mail));assert.equal(new Set(item.rocks).size,item.rocks.length);
    assert.ok(Math.abs(g.x-item.mail)<=2);
    V.steer(g,item.mail);V.tick(g,item.at-g.time+.001,rng);n++;
    assert.ok(n<=60);
  }
  assert.ok(n>40);assert.equal(g.caught,n);assert.equal(g.hits,0);
});
