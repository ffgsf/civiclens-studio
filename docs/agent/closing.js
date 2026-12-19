'use strict';
// Deliberately no access to IndexedDB, localStorage, model calls or payment APIs.
(function(root){
 const sample={schema:'shop.v1',date:'2026-12-19',sales:1,refunds:0,gross:1850,returned:0,cash:1850,lowStock:[{name:'羽毛逗猫棒',qty:2}]};
 function ensure(ok,msg){if(!ok)throw Error(msg)}
 function shape(x,keys){
  return !!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
 }
 const whole=(n,max=1e12)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
 const money=n=>(n<0?'-':'')+'¥'+Math.floor(Math.abs(n)/100)+'.'+String(Math.abs(n)%100).padStart(2,'0');
 function parse(raw){
  let x;
  try{x=JSON.parse(raw)}catch{throw Error('素材应为爪印小店复制的完整 JSON 汇总。请检查是否漏了括号。')}
  ensure(shape(x,Object.keys(sample))&&x.schema==='shop.v1','只接受 shop.v1 匿名汇总，请移除额外字段或重新复制。');
  const day=typeof x.date==='string'&&/^\d{4}-\d\d-\d\d$/.test(x.date)&&Date.parse(x.date+'T00:00:00Z');
  ensure(Number.isFinite(day)&&new Date(day).toISOString().slice(0,10)===x.date,'汇总日期无效。');
  for(const key of ['sales','refunds','gross','returned'])ensure(whole(x[key]),'单数和金额须为非负整数，金额单位是分。');
  ensure((x.sales===0)===(x.gross===0)&&(x.refunds===0)===(x.returned===0)&&x.sales<=x.gross&&x.refunds<=x.returned,'单数和金额不相符。请检查销售及冲销记录。');
  ensure(Number.isSafeInteger(x.cash)&&x.gross-x.returned===x.cash,'净额不相符。请回到小铺复核销售和冲销，暂不生成交班清单。');
  ensure(Array.isArray(x.lowStock)&&x.lowStock.length<=20&&x.lowStock.every(row=>
    shape(row,['name','qty'])&&typeof row.name==='string'&&/^[\p{L}\p{N} ·（）()-]{1,40}$/u.test(row.name)&&row.name.trim()&&whole(row.qty,1e6)),
    '低库存清单格式不正确，请重新复制。');
  return x;
 }
 function verify({material}){
  const x=parse(material);
  return {title:x.date+' · 汇总数字相符',text:[
   '销售 '+x.sales+' 单　'+money(x.gross)+'　／　冲销 '+x.refunds+' 单　'+money(x.returned),
   '当日现金净入　'+money(x.gross)+' − '+money(x.returned)+' = '+money(x.cash),
   '仅复算粘贴的演示数字。未读取原始订单，也未核对钱箱。'
  ].join('\n')};
 }
 function cashCounts(goal){
  if(!/备用金|实点|实盘|钱箱|实数|盘点现金/.test(goal))return null;
  const tip='请按“备用金 100 元，实点 118.50 元”填写两笔非负金额，最多两位小数。';
  function read(label){
   const re=new RegExp(label+String.raw`\s*(?:为|是|[:：])?\s*[￥¥]?(\d{1,8})(?:\.(\d{1,2}))?\s*元(?=$|[，。；、,;！!？?\s])`,'gu');
   const hits=Array.from(goal.matchAll(re));
   ensure(hits.length===1&&goal.split(label).length===2,tip);
   return Number(hits[0][1])*100+Number((hits[0][2]||'').padEnd(2,'0'));
  }
  return {opening:read('备用金'),count:read('实点')};
 }
 function report(ctx){
  const x=parse(ctx.material),prev=ctx.results?.shop_check;
  ensure(prev&&prev.text===verify(ctx).text,'请先校验同一份收银汇总。');
  const lines=['日期　'+x.date+'　／　现金净入 '+money(x.cash)];
  const counts=cashCounts(ctx.goal);
  if(counts){
   const due=counts.opening+x.cash,diff=counts.count-due;
   lines.push('应有　'+money(counts.opening)+' + ('+money(x.cash)+') = '+money(due)+'　／　实点 '+money(counts.count));
   if(due<0)lines.push('应有现金为负，请核对跨日冲销和钱箱调入，暂不判断差额。');
   else lines.push(diff?(diff>0?'多出 ':'短少 ')+money(Math.abs(diff))+'。请复点，再查找零、冲销和其他钱箱变动。':'实点与应有现金一致。');
  }else lines.push('未实点。可在任务中加上“备用金 100 元，实点 118.50 元”再核对。');
  lines.push(x.lowStock.length?'需复查库存　'+x.lowStock.map(p=>p.name+'（余 '+p.qty+'）').join('、'):'汇总未列出低库存商品。',
    '假设本日只有现金销售和冲销。仅供演练，无记账、收款或补货操作。');
  return {title:'交班清单 · 演示',text:lines.join('\n')};
 }
 const api=Object.freeze({verify,report,example:JSON.stringify(sample)});
 if(typeof module!=='undefined')module.exports=api;else root.ShopClose=api;
})(globalThis);
