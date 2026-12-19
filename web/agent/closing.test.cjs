const test=require('node:test'),assert=require('node:assert/strict');
const api=require('./core.js'),tools=require('./tools.js'),closing=require('./closing.js'),catalog=require('./catalog.js');
const goal=catalog['shop-close'].example;
test('day close: never ask the model, verify both steps across a checkpoint',async()=>{
 assert.equal(api.routing(goal,'compare'),'shop');
 const job=api.plan(goal,closing.example,'study');
 assert.deepEqual(job.steps.map(t=>t.name),['shop_check','shop_report']);
 await api.tick(job,{invoke:tools.run});
 const second=api.unpack(api.pack(job));
 await api.tick(second,{invoke:tools.run});
 assert.match(second.results.shop_report.text,/短少 ¥0.50/);
 const x=JSON.parse(api.pack(second));
 delete x.checksum;delete x.retry;delete x.flow;
 x.rows[1].text='与现金相符';
 assert.throws(()=>api.unpack(JSON.stringify(x)),/收银汇总/);
});
test('reject unsafe and inconsistent input',()=>{
 for(const patch of [{date:'2026-02-29'},{cash:999},{gross:120.05},{customer:'x'},{lowStock:[{name:'<script>',qty:2}]}])
  assert.throws(()=>closing.verify({material:JSON.stringify({...JSON.parse(closing.example),...patch})}));
 assert.throws(()=>api.plan('帮我收款',closing.example),/只核对/);
 assert.throws(()=>api.plan('收银日结'),/汇总/);
});
test('never infer physical cash or silently round it',()=>{
 const ctx={goal:'收银日结',material:closing.example};
 ctx.results={shop_check:closing.verify(ctx)};
 assert.match(closing.report(ctx).text,/未实点/);
 assert.throws(()=>closing.report({...ctx,goal:'备用金 0 元，实点 18.501 元'}),/小数/);
 assert.match(closing.report({...ctx,goal:'备用金 0 元，实点 18.50 元'}).text,/实点与应有现金一致/);
});
test('allow a net refund on a different calendar date',()=>{
 const material=JSON.stringify({...JSON.parse(closing.example),sales:0,gross:0,returned:650,refunds:1,cash:-650});
 assert.match(closing.verify({material}).text,/-¥6.50/);
});
test('model routing and crane instructions',()=>{
 assert.equal(api.routing('码头吊车怎么玩'),'direct');
 assert.equal(api.routing('码头吊车怎么玩','compare'),'model');
 assert.equal(api.routing('/study 考考我'),'pinned');
 assert.equal(api.routing('不太确定'),'model');
 assert.equal(api.plan('码头吊车怎么玩').steps[0].name,'game_guide');
 assert.ok(require('../create/brief.js').run('game_guide',{goal:'吊车游戏'}).data.crane);
});
