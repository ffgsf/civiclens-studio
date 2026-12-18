'use strict';
(()=>{
 const $=id=>document.getElementById(id), key='civiclens.drill.v1';
 let s=Drill.restore(null), retry=false;
 const unavailable=()=>{$('state').textContent='浏览器没有提供本地存储，本次进度仅在当前页面有效。'};
 try{s=Drill.restore(localStorage.getItem(key))}catch{unavailable()}
 function save(){
  try{localStorage.setItem(key,JSON.stringify({schema:1,...s}))}catch{unavailable()}
 }
 function go(id,again=false){
  s.at=id;retry=again;save();render();$('title').focus();
 }
 function render(){
  const c=Drill.find(s.at), v=retry?undefined:s.answers[c.id]?.last, r=Drill.report(s);
  $('no').textContent='原文　/　'+String(Drill.cases.indexOf(c)+1).padStart(2,'0');
  $('title').textContent=c.title;
  $('meter').textContent='已练 '+r.done+' / '+Drill.cases.length;
  $('stats').textContent='首次答对 '+r.first+' 题　待重练 '+r.missed.length+' 题';
  $('steps').replaceChildren();
  for(const [i,item] of Drill.cases.entries()){
   const el=document.createElement('button'),pick=s.answers[item.id]?.last;
   const ok=pick===item.key;
   el.textContent=i+1;el.className=pick?(ok?'ok':'miss'):'';
   el.setAttribute('aria-label','第 '+(i+1)+' 题，'+(pick?(ok?'已答对':'待重练'):'未作答'));
   if(c===item)el.setAttribute('aria-current','step');
   el.onclick=()=>go(item.id);$('steps').append(el);
  }
  $('source').textContent=c.source;$('reveal').hidden=!v;
  $('manual').hidden=true;$('copy').textContent='复制练习提示词';
  for(const k of ['a','b']){
   const btn=$(k),right=k===c.key;
   $('t'+k).textContent=c[k];
   btn.className=v?(right?'correct':'wrong'):'';
   btn.querySelector('em').textContent=v?((k===v?'你的选择 · ':'')+(right?'原文支持':'依据不足')):'';
   btn.disabled=!!v;
   btn.onclick=()=>{if(v)return; Drill.choose(s,c.id,k);retry=false;save();render();$('verdict').tabIndex=-1;$('verdict').focus()};
  }
  if(v){
   const parts=c.source.split(c.quote),mark=document.createElement('mark');
   mark.textContent=c.quote;$('source').replaceChildren(parts[0],mark,parts[1]);
   $('verdict').textContent=(v===c.key?'答对了':'再看一眼原文')+' · '+c.tag;
   $('why').textContent=c.why;$('rule').textContent=c.rule;
   $('write').href='../write/index.html?exercise='+encodeURIComponent(c.id);
   $('copy').onclick=async()=>{
    const value=Drill.challenge(c);
    try{await navigator.clipboard.writeText(value);if(s.at===c.id)$('copy').textContent='已复制'}
    catch{if(s.at===c.id){$('manual').hidden=false;$('manual').value=value;$('manual').select();$('copy').textContent='请手动复制'}}
   };
  }
  $('review').disabled=!r.missed.length||retry;
  $('review').onclick=()=>go(r.missed[0],true);
  const index=Drill.cases.indexOf(c), seq=Drill.cases.slice(index+1).concat(Drill.cases.slice(0,index));
  const left=seq.find(item=>r.left.includes(item.id)), wrong=seq.find(item=>r.missed.includes(item.id));
  const next=left||wrong||(r.missed.length?c:null);
  $('next').disabled=!next;
  $('next').textContent=left?(v?'下一题 →':'跳过本题 →'):wrong?'练下一道错题 →':r.missed.length?'再试一次':r.done===Drill.cases.length?'全部完成 ✓':'请先选一版';
  $('next').onclick=()=>{if(next)go(next.id,!left)};
  if(retry){$('next').textContent='退出重练';$('next').disabled=false;$('next').onclick=()=>go(c.id)}
 }
 $('reset').onclick=()=>{
  if(!confirm('清空这组练习的答题进度并重新开始？其他工具的存档会保留。'))return;
  s=Drill.restore(null);go(s.at)
 };
 render();
})();
