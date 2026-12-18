'use strict';
const {report,baseline}=window.CIVIC_RUNS;
const strategies={rule:'仅规则',qwen:'模型优先',auto:'按需调用'};
const target=id=>document.getElementById(id);
function item(tag,t,cls=''){
 const e=document.createElement(tag); e.textContent=t;e.className=cls;return e;
}
const label=k=>report.topics[k]||'范围外';
for(const [key,text] of Object.entries(strategies)){
 const s=report.summary[key],box=item('div','','score'), bar=item('meter','');
 bar.max=report.rows.length;bar.value=s.hit;bar.setAttribute('aria-label',text+'命中数');
 const line=item('div','','line');line.append(item('b',text),item('small','调用 '+s.model_calls+' 次'));
 box.append(line,item('strong',s.hit+' / '+bar.max),bar,item('small','中位 '+s.median+' ms　P95 '+s.p95+' ms'));
 target('scores').append(box);
}
const old=new Map(baseline.rows.map(row=>[row.query,row.qwen]));
let filter='all';
function render(){
 const str=target('search').value.trim().toLowerCase();
 const rows=report.rows.filter(r=>(r.query+label(r.expected)).toLowerCase().includes(str)&&
  (filter==='all'||filter==='miss'&&!r.rule.ok||filter==='fix'&&!old.get(r.query).ok||
    filter==='calls'&&/^(本地模型分类|分类不确定|分类不可用)/.test(r.auto.path)));
 target('count').textContent=rows.length+' / '+report.rows.length+' 条 · 选择问题展开轨迹';
 target('rows').replaceChildren();
 if(!rows.length)target('rows').append(item('p','暂无匹配，请更换搜索词或筛选条件。','quiet'));
 for(const r of rows){
  const box=item('details',''), title=item('summary',''), lines=item('div','','lines');
  title.append(item('span',label(r.expected),'tag'+(r.rule.ok?'':' miss')),item('span',r.query));
  lines.append(item('p','预期类别　'+label(r.expected),'quiet'));
  for(const [name,x] of [['修复前模型',old.get(r.query)],...Object.entries(strategies).map(([k,v])=>[v,r[k]])]){
   const line=item('p','');line.append(item('strong',name+'　'+(x.ok?'命中':'未命中')+' · '+label(x.pred)),item('span',x.ms+' ms　'+x.path,'quiet'));lines.append(line);
  }
  box.append(title,lines);target('rows').append(box);
 }
}
document.querySelectorAll('[data-filter]').forEach(b=>b.addEventListener('click',()=>{
 filter=b.dataset.filter;document.querySelectorAll('[data-filter]').forEach(s=>s.setAttribute('aria-pressed',String(s===b)));render();
}));
target('search').addEventListener('input',render);render();
