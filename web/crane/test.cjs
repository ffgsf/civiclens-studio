const test=require('node:test');
const assert=require('node:assert/strict');
const P=require('./physics.js');

function stepUntil(s,stage) {
  for(let i=0;i<480;i++){
    P.advance(s);
    if(s.stage===stage)return;
  }
  assert.fail('未到达阶段 '+stage);
}
test('用解析落点瞄准移动船只，六轮都能命中，终局不能再次松钩',()=>{
  const s=P.start();
  for(let i=0;i<6;i++) {
    assert.equal(s.rounds.length,i);
    const r=P.settings(s);
    for(let step=0;step<600&&!P.predict(s.cart,r).perfect;step++)
      P.advance(s,Math.sign(P.boat(s.cart,r)-s.cart.x));
    const p=P.predict(s.cart,r);
    assert.equal(p.perfect,true);
    assert.ok(Math.abs(P.position(s.cart,r,p.flight).y+P.HH-P.DECK)<1e-8);
    assert.notEqual(p.target,P.boat(s.cart,r));
    assert.equal(P.drop(s),true);
    assert.equal(P.drop(s),false);
    stepUntil(s,'result');
    const after=P.points(s);
    assert.equal(after.bonus,150+i*10);
    stepUntil(s,i===5?'done':'aim');
    assert.deepEqual(P.points(s),after);
  }
  assert.deepEqual(P.points(s),{total:1050,hits:6,perfect:6,chain:6,bonus:200});
  assert.equal(P.drop(s),false);
  assert.throws(()=>P.pack(s));
});
test('箱底须完整落在甲板；脱靶会清空连击',()=>{
  const s=P.start(),r=P.settings(s);
  const straight={x:480,v:0,a:0,w:0,phase:0};
  const centered=i=>{
    const rr=P.settings({...s,rounds:Array(i)});
    return {...straight,x:P.predict(straight,rr).target};
  };
  const edge={...centered(0),x:centered(0).x+r.half-P.HW};
  assert.equal(P.predict(edge,r).hit,true);
  assert.equal(P.predict({...edge,x:edge.x+.1},r).hit,false);
  assert.deepEqual(P.score([centered(0),{...straight,x:200},centered(2)]),
    {total:300,hits:2,perfect:2,chain:1,bonus:150});
});
test('练习重放保留松钩位置和速度，降低重力延长飞行，不写挑战进度',()=>{
  const s=P.start(true);
  assert.equal(P.replay(s),false);
  s.lab.speed=0;
  for(let i=0;i<90;i++)P.advance(s,1);
  const before=P.predict(s.cart,P.settings(s)),cart={...s.cart};
  P.drop(s);stepUntil(s,'aim');
  s.lab.gravity=440;
  assert.equal(P.replay(s),true);
  assert.equal(P.replay(s),false);
  assert.deepEqual(s.cart,cart);
  const after=P.predict(s.cart,P.settings(s));
  assert.ok(after.flight>before.flight&&after.x>before.x);
  assert.equal(after.target,before.target);
  stepUntil(s,'aim');
  assert.equal(s.rounds.length,0);
  assert.equal(P.points(s).total,0);
  assert.throws(()=>P.pack(s));
});
test('瞄准、下落和落地均能读档，分数重算；异常输入拒绝恢复',()=>{
  const s=P.start();
  assert.deepEqual(P.restore(P.pack(s)),s);
  P.drop(s);stepUntil(s,'aim');
  P.drop(s);P.advance(s);
  const copy=P.restore(P.pack(s));
  assert.deepEqual(copy,s);
  stepUntil(s,'result');stepUntil(copy,'result');
  assert.deepEqual(P.restore(P.pack(copy)),s);
  const x=JSON.parse(P.pack(s));
  assert.deepEqual(P.restore(JSON.stringify({...x,score:10000})),s);
  for(const edit of [{cart:null},{cart:{...x.cart,a:1}},{t:0},{t:9},{rounds:Array(6).fill(s.cart)},
     {stage:'done'},{version:4},{stage:'air'},{rounds:[false]}])
    assert.equal(P.restore(JSON.stringify({...x,...edit})),null);
  for(const raw of ['','{','null',null,' '.repeat(3201)])assert.equal(P.restore(raw),null);
});
