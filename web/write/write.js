'use strict';
(()=>{
 const $=id=>document.getElementById(id), W=Writing, storageKey='civiclens.write.v1';
 let mode='summary',demo=0,available=false,working=false,timeout,dirty=false;
 const msg=(s)=>{clearTimeout(timeout);$('msg').textContent=s;timeout=setTimeout(()=>{$('msg').textContent=''},6000)};
 const txt=()=> $('source').value;
 function reset(){ $('agree').checked=false; $('send').disabled=true; }
 function update(){
  $('chars').value=txt().length+' / 1800';
  for(const id of ['a','b'])$(id+'Stats').textContent=W.stats(txt(),$(id).value);
  $('send').disabled=!available||working||!$('agree').checked||!txt().trim();
 }
 function setOutput(title,body,note=''){
  $('outTitle').textContent=title;$('result').textContent=body;$('resultInfo').textContent=note;
  for(const id of ['copy','toA','toB'])$(id).disabled=!body;
 }
 function invalidate(){dirty=true;reset();setOutput('提示词','','点击「整理提示词」更新结果');update()}
 function renderMode(key){
  mode=key;
  for(const el of $('modes').children)el.setAttribute('aria-pressed',String(el.dataset.key===key));
 }
 function build(){if(!txt().trim())return msg('请先填写原文');setOutput('提示词',W.prompt(mode,txt()),'仅在本页整理，可复制给其他模型');reset()}
 for(const [key,[label]] of Object.entries(W.tasks)){
  const el=document.createElement('button');el.textContent=label;el.dataset.key=key;
  el.onclick=()=>{if(working)return;renderMode(key);invalidate();if(txt().trim())build()};$('modes').append(el);
 }
 $('build').onclick=build;
 $('local').onclick=()=>{const lines=W.extract(txt());if(!lines)return msg('请先输入有内容的原文');reset();setOutput('提取原句',lines,'本地按首句、数字和关键词选择至多三句')};
 $('sample').onclick=()=>{if(dirty&&txt()&&!confirm('替换当前原文？两版记录会保留。'))return;$('source').value=W.samples[++demo%W.samples.length];invalidate();build()};
 $('source').oninput=invalidate;
 for(const id of ['a','b','verdict'])$(id).oninput=()=>{dirty=true;update()};
 $('clear').onclick=()=>{if(dirty&&!confirm('清空当前编辑内容？本地存档不会受影响。'))return;
  for(const id of ['a','b','verdict','source','name'])$(id).value='';invalidate();dirty=false;$('source').focus()};
 $('swap').onclick=()=>{const a=$('a').value;$('a').value=$('b').value;$('b').value=a;dirty=true;update()};
 for(const id of ['a','b'])$('to'+id.toUpperCase()).onclick=()=>{if($(id).value&&!confirm('覆盖现有版本 '+id.toUpperCase()+'？'))return;$(id).value=$('result').textContent;dirty=true;update();msg('已放入版本 '+id.toUpperCase())};
 $('copy').onclick=async()=>{try{await navigator.clipboard.writeText($('result').textContent);msg('已复制到剪贴板')}catch{const r=document.createRange();r.selectNodeContents($('result'));const s=getSelection();s.removeAllRanges();s.addRange(r);msg('文字已选中，请按 Ctrl+C 或长按复制')}};
 function download(value,name,type){const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([value],{type}));link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1500)}
 function capture(){
  return W.parse({format:'CivicWrite/1',date:new Date().toISOString(),mode,source:txt(),title:$('outTitle').textContent,result:$('result').textContent,info:$('resultInfo').textContent,a:$('a').value,b:$('b').value,verdict:$('verdict').value,name:$('name').value.trim()||W.tasks[mode][0]});
 }
 function restore(data){
  const d=W.parse(data);if(dirty&&!confirm('载入存档会替换本页内容，继续吗？'))return;
  renderMode(d.mode);for(const id of ['source','name','a','b','verdict'])$(id).value=d[id];setOutput(d.title,d.result,d.info);
  reset();update();dirty=false;$('vault').close();msg('已恢复 '+d.name+'，未发送任何内容');
 }
 $('export').onclick=()=>{const d=capture();const block=s=>'    '+s.replaceAll('\n','\n    ');download('# '+W.tasks[mode][0]+'\n\n'+[['素材',d.source],['整理结果',d.result],['A',d.a],['B',d.b],['比较笔记',d.verdict]].map(([title,v])=>'## '+title+'\n\n'+block(v)).join('\n\n'),'写作对照.md','text/markdown')};
 function library(){const list=JSON.parse(localStorage.getItem(storageKey)||'[]');if(!Array.isArray(list)||list.length>24)throw Error('本地存档无法读取，请先导出当前内容');return list.map(W.parse)}
 function showVault(){
  $('tip').textContent='';$('saved').replaceChildren();
  if(!$('vault').open)$('vault').showModal();
  try{
   const items=library();if(!items.length)$('tip').textContent='还没有本地存档，可直接导入 JSON。';
   items.forEach((d,i)=>{
    const row=document.createElement('div');row.className='entry line';const span=document.createElement('span');span.textContent=d.name;
    const small=document.createElement('small');small.textContent=W.tasks[d.mode][0]+' · '+new Date(d.date).toLocaleString();span.append(small);row.append(span);
    for(const [name,act] of [['读档',()=>restore(d)],['导出',()=>download(JSON.stringify(d,null,2),'写作台.json','application/json')],['移除',()=>{if(!confirm('移除此条本地存档？可先导出备份。'))return;
    if(JSON.stringify(library())!==JSON.stringify(items))return showVault();items.splice(i,1);localStorage.setItem(storageKey,JSON.stringify(items));showVault()}]]){
     const b=document.createElement('button');b.textContent=name;b.onclick=()=>{try{act()}catch{$('tip').textContent='无法操作存档，请检查浏览器存储权限。'}};row.append(b)
    }$('saved').append(row);
   })
  }catch{$('tip').textContent='本地存储不可用，请用 JSON 导入导出。'}
 }
 $('save').onclick=$('open').onclick=showVault;
 $('persist').onclick=()=>{try{const items=library();if(items.length>=24){$('tip').textContent='已有 24 份，请先导出备份并移除不用的存档。';return}items.unshift(capture());localStorage.setItem(storageKey,JSON.stringify(items));dirty=false;showVault();$('tip').textContent='已保存。'}catch{$('tip').textContent='保存失败，请直接导出 JSON。'}};
 $('close').onclick=()=>$('vault').close();
 $('json').onclick=()=>download(JSON.stringify(capture(),null,2),'写作台.json','application/json');
 $('import').onclick=()=>$('file').click();
 $('file').onchange=async()=>{const f=$('file').files[0];$('file').value='';if(!f)return;try{if(f.size>160000)throw Error();restore(JSON.parse(await f.text()))}catch{$('tip').textContent='文件无效或过大，原内容未变。'}};
 const server=['127.0.0.1','localhost'].includes(location.hostname)&&location.protocol==='http:';
 async function status(){
  available=false;
  if(server){
   try{
    const r=await fetch('/api/workbench',{cache:'no-store'});if(!r.ok)throw Error();const s=await r.json();
    available=!!s.configured&&s.calls<s.max_calls&&s.remaining_cny>=.01;
    $('state').textContent=available?'DeepSeek Flash · 按次确认':'本机服务 · 本地整理';
    $('budget').textContent=(s.configured?'累计估算 '+s.spent_cny.toFixed(6)+' / '+s.budget_cny.toFixed(2)+' 元，共 '+s.calls+' 次。':'未设置服务端密钥。可先复制提示词。')+(s.last_error||'');
    $('cloudForm').hidden=!available;update();return;
   }catch{}
  }
  $('cloudForm').hidden=true;$('state').textContent='浏览器版 · 无需密钥';
  $('budget').textContent='此页不接收密钥。可复制提示词给其他模型，或在个人电脑启动已配置密钥的 Linux 版。';update()
 }
 $('agree').onchange=update;
 $('send').onclick=async()=>{
  if(working||!available||!$('agree').checked||!txt().trim())return;
  if($('a').value&&!confirm('生成成功后将覆盖版本 A。确认发送这次请求？')){reset();return}
  const payload={mode,text:txt(),consent:true};working=true;reset();
  const locked=[...document.querySelectorAll('button,textarea,input')];locked.forEach(b=>b.disabled=true);$('send').textContent='生成中…';
  try{
   const r=await fetch('/api/workbench',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(35000)});
   const d=await r.json();if(!r.ok||!d.ok){msg(d.reason||d.detail||'本次生成未完成');return}
   $('a').value=d.text;setOutput('DeepSeek 结果',d.text,d.ms+' ms · 本次估算 '+Number(d.usage.cost_cny||0).toFixed(6)+' 元');dirty=true;msg('生成完成，已放入 A')
  }catch{msg('连接中断，未自动重试。请先核对用量。')}
  finally{working=false;locked.forEach(b=>b.disabled=false);$('send').textContent='生成到 A';reset();update();await status()}
 };
 const exercise=Drill.find(new URLSearchParams(location.search).get('exercise'));
 $('source').value=exercise?exercise.source:W.samples[0];renderMode(mode);
 if(exercise){
  $('a').value=exercise.a;$('b').value=exercise.b;
  setOutput('核对练习 · '+exercise.title,Drill.challenge(exercise),'仅载入内置例题。下方两版请逐句与原文核对。');
  reset();
 }else build();
 update();status();
})();
