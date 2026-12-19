'use strict';
(()=>{
 const $=id=>document.getElementById(id),A=DeskCore,C=DeskCatalog,key='civiclens.agent.1';
 const demos={'shop-close':ShopClose.example,'text-review':'小组共收回 42 份问卷，其中 9 份没有写建议。大家计划下次再发出 80 份。具体日期尚未确定。',
  journal:'周三在河堤录了风声。周六试着用四组画面剪一段旅行短片。下周想学习如何给镜头留白。'};
 const places={image_brief:'create/index.html#image',video_brief:'create/index.html#film',game_guide:'play/index.html',
  forecast_window:'outside/index.html',make_story:'studio/index.html',make_srt:'studio/index.html',
  extract_text:'write/index.html',compare_facts:'write/index.html',writing_prompt:'write/index.html',drill_card:'drill/index.html',
  bench_result:'bench.html',palette_check:'palette/index.html',pocket_prompt:'pocket/index.html',lamp_check:'lab/index.html',
  shop_check:'shop/index.html',shop_report:'shop/index.html',query_tickets:'civic.html',search_guides:'civic.html'};
 let service=false,model=false,busy=false,job=null,stopping=false,preview='',sample='';
 function el(tag,text,cls){
  const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;
 }
 function button(text,fn){const b=el('button',text);b.onclick=fn;return b}
 function say(message,err=false){$('notice').className=err?'error':'';$('notice').textContent=message}
 function lock(state){
  busy=state;
  for(const id of ['goal','material','plan','read','llm','fail','live','one','all'])$(id).disabled=state;
  document.querySelectorAll('#chips button,#skills button').forEach(b=>b.disabled=state);
  $('save').disabled=state||!job;
 }
 async function request(path,body,timeout=24500,signal){
  const limit=AbortSignal.timeout(timeout);
  const r=await fetch('/api/desk/'+path,{cache:'no-store',signal:signal&&AbortSignal.any?AbortSignal.any([signal,limit]):limit,
   ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  if(!r.ok)throw Error('本机服务不可用，请检查 Linux 服务与同步状态。');
  return await r.json();
 }
 async function detect(){
  if(location.protocol==='http:'&&['localhost','127.0.0.1'].includes(location.hostname)){
   try{const info=await request('status',null,2600);service=info.desk===1;model=service&&info.local===true}catch{}
  }
  $('mode').textContent=model?'本机千问可用':service?'本机 · 规则选路':'浏览器 · 规则选路';
  $('llmLabel').hidden=!model;
  $('privacy').textContent=service?'仅将任务发给本机，素材留在浏览器。':'无需密钥，素材和任务留在浏览器。';
 }
 const connected=detect();
 // Cache each successful script independently so that a failed second script can be retried.
 const scripts=new Map();
 function loadFile(src){
  if(!scripts.has(src))scripts.set(src,new Promise((resolve,reject)=>{
   const tag=document.createElement('script');tag.src=src;tag.onload=resolve;
   tag.onerror=()=>{tag.remove();reject(Error('浏览器统计组件加载失败，请检查静态站文件后重试。'))};
   document.head.append(tag);
  }).catch(error=>{scripts.delete(src);throw error}));
  return scripts.get(src);
 }
 async function civic(name,args,signal){
  let row;
  if(service)row=await request('civic',{name,...args},16500,signal);
  else{
   for(const src of ['../db.js','../sqlite.js','../browser.js']){
    await loadFile(src);signal.throwIfAborted();
   }
   row=await window.CivicBrowser.observe(name,args.topic,args.street,args.days);
  }
  const scope=service?'本机 · MCP':'静态 · SQLite / 词法检索';
  const topic=A.topics[args.topic][0];
  if(name==='query_tickets'){
   const {total,previous,start,end}=row,delta=total-previous;
   if(!Number.isInteger(total)||!Number.isInteger(previous))throw Error('缺少可核对的统计结果。');
   return {title:'城市研判 · 受理量',text:[(args.street||'全市')+' · '+topic+' · 近 '+args.days+' 天',
    '本期 '+total+' 件　上期 '+previous+' 件　'+(!delta?'持平':(delta>0?'增加 ':'减少 ')+Math.abs(delta)+' 件'),
    '本期 '+start+' 至 '+end+'，与紧邻的前一期比较。合成数据，按受理日统计。',scope].join('\n')};
  }
  const hit=row.hits?.find(h=>h.id===args.topic+'-route'&&h.scope==='operator');
  if(!hit)throw Error('没有找到受理员可见的对应条款，未猜测责任部门。');
  return {title:'城市研判 · 流转依据',text:hit.text+'\n\n'+hit.title+' · '+hit.id+' · '+hit.version+' · '+scope+'\n虚构演示指引，未派单。'};
 }
 async function invoke(name,ctx,signal){
  if($('fail').checked){$('fail').checked=false;throw Error('模拟超时，尚未调用此工具。请点“重试并继续”。')}
  if(name==='query_tickets'||name==='search_guides')return civic(name,ctx.city,signal);
  if(name==='forecast_window'&&$('live').checked){
   const place=Outside.CITIES.find(c=>c.name==='厦门');
   try{
    const r=await fetch(Outside.forecastURL(place),{signal:AbortSignal.timeout(9000),credentials:'omit',
     redirect:'error',referrerPolicy:'no-referrer',cache:'no-store'});
    if(!r.ok)throw Error();
    const raw=await r.json();Outside.normalize(raw);ctx.liveWeather={place,raw,fetched:Date.now()};
   }catch{throw Error('预报获取失败，已暂停。请重试，或手动取消勾选后使用演示天气。')}
  }
  if(['image_brief','video_brief','game_guide'].includes(name))return HarborBrief.run(name,ctx);
  return DeskTools.run(name,ctx);
 }
 function reset(){
  job=null;preview='';$('live').checked=false;$('count').textContent=$('material').value.length+' / 4800';
  for(const b of $('chips').children)b.setAttribute('aria-pressed',String($('goal').value===C[b.dataset.id].example));
  $('save').disabled=true;say('');paint();
 }
 function fill(id){
  if(busy)return;
  if($('material').value&&$('material').value!==sample&&!confirm('替换当前素材为示例？已手动保存的任务不受影响。'))return;
  sample=demos[id]||'';$('goal').value=C[id].example;$('material').value=sample;
  $('materialPanel').open=!!sample;reset();$('goal').focus();
 }
 function row(name,info,index,cls){
  const li=el('li',undefined,cls),body=el('div');body.append(el('b',name),el('span',info));
  li.append(el('i',cls==='done'?'✓':cls==='error'?'!':index+1),body);$('steps').append(li);return li;
 }
 function paint(active){
  const steps=$('steps'),output=$('cards'),log=$('log');
  steps.replaceChildren();output.replaceChildren();log.replaceChildren();
  $('controls').hidden=!job||job.status==='done';$('outputs').hidden=!job||!Object.keys(job.results).length;
  $('logPanel').hidden=!job;$('liveLabel').hidden=!job||!job.steps.some(t=>t.name==='forecast_window')||!!job.results.forecast_window;
  if(!job){
   $('amount').textContent='等待任务';$('planInfo').textContent='可以先试左边的拍摄示例。';
   ['选择技能','确认工具和数据来源','逐步执行，查看成品'].forEach((v,i)=>row(v,[
    '根据任务匹配技能手册，缺少条件会向你追问。','只有你确认后才会运行工具。','可随时暂停，保留已经完成的结果。'][i],i,''));return;
  }
  $('amount').textContent=Object.keys(job.results).length+' / '+job.steps.length+' 已完成';
  $('planInfo').replaceChildren(el('b',job.skills.map(k=>C[k].title).join(' ＋ ')),el('br'),document.createTextNode(job.source));
  const last=job.trace.at(-1);
  job.steps.forEach((t,i)=>{
   const done=Object.hasOwn(job.results,t.name),fail=job.status==='failed'&&last?.name===t.name;
   const note=t.needs.length?'使用 '+t.needs.map(k=>A.names[k]).join('、')+' 的结果':C[t.skill].tools[t.name];
   row(A.names[t.name],note,i,done?'done':active===t.name?'active':fail?'error':'');
  });
  $('all').textContent=job.status==='failed'?'重试并继续':job.status==='paused'?'继续执行':'执行全部';
  $('one').hidden=$('all').hidden=busy;$('pause').hidden=!busy;
  for(const [name,result] of Object.entries(job.results)){
   const card=el('article',undefined,'card'),top=el('div',undefined,'row'),options=el('div',undefined,'row');
   const link=el('a','打开原工具 ↗');link.href='../'+places[name];link.target='_blank';link.rel='noopener';
   if(name==='game_guide'&&result.data?.signal)link.href='../signal/index.html';
   if(name==='game_guide'&&result.data?.crane)link.href='../crane/index.html';
   top.append(el('h3',result.title),link);
   const text=el('pre',result.text);
   options.append(button('复制文字',async()=>{
    try{await navigator.clipboard.writeText(result.text);say('文字已复制。')}
    catch{const range=document.createRange();range.selectNodeContents(text);const sel=getSelection();sel.removeAllRanges();sel.addRange(range);say('已选中文字，请手动复制。')}
   }));
   if(name==='make_srt')options.append(button('下载字幕 .srt',()=>download('澄见字幕.srt',result.text)));
   if(name==='make_story')options.append(button('下载分镜工程 .json',()=>download('澄见分镜.json',JSON.stringify(JingXu.validate(result.data),null,2))));
   card.append(top,text,options);output.append(card);
  }
  if(preview)log.append(el('p',preview));
  for(const line of job.trace)log.append(el('p',line.name+'  ·  '+line.ms+' ms  ·  '+line.detail,line.kind==='fail'?'error':''));
  const restores=job.trace.filter(line=>line.kind==='restore').length;
  $('traceCount').textContent=(job.trace.length-restores)+' 次工具尝试'+(restores?' · 读档 '+restores+' 项':'');
 }
 function download(name,value){
  const a=el('a');a.href=URL.createObjectURL(new Blob([value],{type:'text/plain;charset=utf-8'}));a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),5000);
 }
 async function previewPlan(){
  if(busy)return;reset();lock(true);say('正在选择技能…');
  const goal=$('goal').value.trim(),material=$('material').value;
  try{
   A.guard(goal,material);await connected;
   let choice='';
   const route=A.routing(goal,model?$('llm').value:'rules');
   if(model&&route==='model'){
    try{
     const data=await request('choose',{goal});
     if(data.ok){choice=data.choice;preview=data.model+' · '+data.ms+' ms · 建议 '+(C[choice]?.title||'补充信息')}
     else preview='千问不可用，改用规则。'+data.reason;
    }catch{preview='模型连接失败，改用规则。'}
   }else preview=route==='shop'?'收银核对仅在浏览器计算，不经过模型。':route==='direct'?'明确匹配一项技能，跳过模型选路。':'本次使用规则或指定技能，未调用模型。';
   job=A.plan(goal,material,choice);
   if(job.steps.some(t=>t.name==='forecast_window')&&/实时|真实|联网/.test(goal)){
    say('已列出计划。查询真实预报需要先勾选联网许可。');
   }else say('计划已就绪。可以只走一步，也可以执行全部。');
  }catch(e){say(e.message,true)}
  finally{lock(false);paint();if(job&&innerWidth<880)$('planPanel').scrollIntoView({block:'start'})}
 }
 async function execute(all){
  if(busy||!job)return;stopping=false;lock(true);paint();say('正在执行…');
  try{
   const io={invoke,select:model&&$('llm').value==='compare'&&!job.skills.includes('shop-close')?(data,signal)=>request('choose',data,24500,signal):null,
    start:t=>{paint(t.name);say('正在'+A.names[t.name]+'…')}};
   if(job.steps.some(t=>t.name==='forecast_window')&&!job.results.forecast_window&&!$('live').checked&&/真实|联网|实时/.test(job.goal)){
    say('任务要求真实天气。请先勾选联网许可，或改写为演示任务。',true);return;
   }
   for(let i=0;i<8;i++){
    await A.tick(job,io);paint();
    if(!all||stopping||job.status!=='paused')break;
    await new Promise(resolve=>setTimeout(resolve,180));
    if(stopping)break;
   }
   if(job.status==='failed'){say(job.trace.at(-1).detail,true);$('logPanel').open=true}
   else say(job.status==='done'?'任务完成，结果在下方。':'已暂停。可以继续执行，或点右上角存档。');
  }catch(e){say(e.message,true)}
  finally{lock(false);paint()}
 }
 $('plan').onclick=previewPlan;$('one').onclick=()=>execute(false);$('all').onclick=()=>execute(true);
 $('pause').onclick=()=>{stopping=true;say('当前步骤完成后会暂停。')};
 for(const id of ['goal','material'])$(id).oninput=reset;
 $('llm').onchange=reset;
 $('save').onclick=()=>{
  try{
   if(!job||busy)return;
   if(localStorage.getItem(key)&&!confirm('替换助手上次的手动存档？其他工具的数据不受影响。'))return;
   localStorage.setItem(key,A.pack(job));say('已在此浏览器保存一个任务。下次点“读档”继续。');
  }catch(e){say(e.code==='desk-save'?e.message:'存档失败，请检查浏览器存储空间和权限。',true)}
 };
 $('read').onclick=()=>{
  try{
   if(busy)return;
   const value=localStorage.getItem(key);if(!value)return say('此浏览器还没有助手存档。');
   const restored=A.unpack(value);
   if((job||$('material').value||$('goal').value!==C['shoot-plan'].example)&&!confirm('用存档替换当前工作区？'))return;
   $('goal').value=restored.goal;$('material').value=restored.material;$('materialPanel').open=!!restored.material;
   reset();job=restored;preview='按存档的任务重新检查计划。没有恢复联网授权，也没有调用工具。';$('fail').checked=false;
   $('save').disabled=false;paint();say('已读档。联网许可已重置，旧预报仅供回看。'+(job.retry?' 接下来重试“'+A.names[job.retry]+'”。':''));
  }catch(e){say((e.code==='desk-save'?e.message:'无法读取此存档。')+'原内容未被修改。',true)}
 };
 const labels=['拍摄与字幕','查诉件','核对原文','出题与评测','查配色','试路灯','写周记','图像与视频','收银日结'];
 Object.values(C).forEach((item,i)=>{
  const b=button(labels[i],()=>fill(item.id));b.dataset.id=item.id;$('chips').append(b);
  const section=el('details'),summary=el('summary',item.title),part=el('div');
  summary.append(el('span',item.id));part.append(el('p',item.rule));
  for(const [name,desc] of Object.entries(item.tools)){
   const p=el('p');p.append(el('code',name),document.createTextNode('　'+desc));part.append(p);
  }
  part.append(button('试试这项技能',()=>fill(item.id)));section.append(summary,part);$('skills').append(section);
 });
 $('total').textContent=Object.keys(C).length+' 份 SKILL.md　 /　 '+Object.keys(A.names).length+' 个工具';
 $('goal').value=C['shoot-plan'].example;reset();
})();
