"use strict";
const $=s=>document.querySelector(s), main=$('#main'), modal=$('#modal');
const paths={
desk:'M3 4h18v13H3z M8 21h8M12 17v4M7 13l4-4 3 2 3-3',
book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
list:'M5 5H3v16h18V5h-2M8 3h8v4H8zM7 12h10M7 16h6',
chart:'M3 3v18h18M7 16v-4M12 16V6M17 16V9',
user:'M17 8a5 5 0 1 1-10 0a5 5 0 1 1 10 0M4 21c0-7 16-7 16 0',
down:'M6 9l6 6 6-6',arrow:'M4 12h16m-6-6 6 6-6 6',history:'M3 5v5h5M4 10a9 9 0 1 1 1 7M12 7v5l4 2',
play:'M7 4l13 8-13 8Z',spark:'M10 5q0 8 8 8-8 0-8 8 0-8-8-8 8 0 8-8ZM18 2v6m-3-3h6',
check:'M5 12l4 4L19 6',stop:'M12 5v9m0 4v1',x:'M6 6l12 12M6 18L18 6',
search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
trace:'M5 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Zm14 13a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM8 5h8a3.5 3.5 0 0 1 0 7H8a3.5 3.5 0 0 0 0 7h8',
file:'M5 3h10l4 4v14H5zM14 3v5h5M9 12h6M9 16h4',
db:'M4 6C4 2 20 2 20 6S4 10 4 6V18C4 22 20 22 20 18V6M4 12C4 16 20 16 20 12',
save:'M12 3v12M7 10l5 5 5-5M4 16v5h16v-5',
redo:'M21 4v6h-6M20 9a9 9 0 1 0 0 7',chat:'M4 4h16v12H9l-5 4ZM8 9h8M8 12h5'
};
const ic=k=>`<svg class="ic" aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[k]}"/></svg>`;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pages={desk:'研判工作台',book:'知识库',list:'核查单',chart:'检索评测'};
const names={pending:'待确认',approved:'已创建',done:'已完成',cancelled:'已取消',clarify:'已暂停',failed:'失败'};
const badge=s=>`<span class="${s==='pending'||s==='clarify'||s==='failed'?'flag':'pill'}">${names[s]}</span>`;
const btn=(a,label,icon='',cls='link')=>`<button data-do="${a}" class="${cls}">${icon?ic(icon):''}${label}</button>`;
const pill=s=>`<span class="pill">${esc(s)}</span>`;
const title=(icon,s)=>`<h2 class="boxTitle">${ic(icon)}${s}</h2>`;
const attr=(a,b)=>`<div class="attr"><span>${a}</span><b>${esc(b)}</b></div>`;
const tabs=(arr,sel)=>`<div class="tabs">${Object.entries(arr).map(([k,v])=>btn(k,v,'',sel===k?'active':'')).join('')}</div>`;
const head=(s,t,extra='')=>`<div class="pair pagehead"><div><h1>${s}</h1><p>${t}</p></div>${extra}</div>`;
const no=s=>`<div class="card empty">${s}</div>`;
const loading=s=>`<div class="card loading">${s}</div>`;
const api=async(path,body)=>{if(window.CivicBrowser)return window.CivicBrowser.api(path,body);const r=await fetch('/api/'+path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});if(!r.ok){let err=await r.json().catch(()=>({}));throw Error(typeof err.detail==='string'?err.detail:'请求未完成，请检查输入或重新启动服务')}return r.json()};
let page='desk', role='operator', meta, current, busy=false, follow=false, chart='trend', usingLLM=true, simulate=false, kbBase=false, docs=[], evalData, evalFilter='all',timer,viewId=0;
const chosen=()=>'?role='+role;
function notify(t){const n=$('#notice');n.hidden=false;n.textContent=t;clearTimeout(timer);timer=setTimeout(()=>n.hidden=true,3600)}
function dialog(s,html){modal.innerHTML=`<div class="mhead"><h2>${s}</h2>${btn('close','关闭','x','smallbtn')}</div><div class="mbody">${html}</div>`;if(!modal.open)modal.showModal()}
function busyState(on){busy=on;document.querySelectorAll('nav button,#role,#main button,#main textarea,#main input:not([data-missing])').forEach(b=>b.disabled=on)}
function autoHeight(){let a=$('#q');if(a){a.style.height='auto';a.style.height=Math.min(130,a.scrollHeight)+'px'}}
function setInput(q,keep=false){follow=keep;$('#q').value=q;autoHeight();$('#inherit').innerHTML=keep?`<div class="row context">沿用条件　${esc(current.context.street||'全市')} · ${meta.topics[current.context.topic]||'全部类型'} · 近 ${current.context.days} 天 ${btn('clear','取消沿用','x')}</div>`:''}
const samples=()=>[
 ['施工噪声研判',meta.sample],['全市对比','近7天全市各街道路灯故障有多少件？哪个街道最多？'],
 ['缺少地点','垃圾堆积，帮我生成一张核查单。'],['内部督办','夜间施工噪声的内部督办要求是什么？'],
 ['口语报修','江湾街道马路上扔了几个大袋子，一直没人收，已经发臭了，该交给谁处理？']
];
let cloudEnabled=false, arrival=new URLSearchParams(location.search);
function cloudTip(){
 const d=meta.cloud;
 if(!d)return '';
 if(!d.configured)return 'DeepSeek 未配置 · 本地模式可直接使用。启用云端请运行本机的「配置DeepSeek」后刷新。';
 return '按需调用 · 仅发送固定词表内的线索，不发送原文。已调用 '+d.calls+' / '+d.max_calls+' 次，累计估算 '+d.spent_cny.toFixed(6)+' / '+d.budget_cny.toFixed(2)+' 元。'+esc(d.last_error);
}
function workspace(){
 main.innerHTML=`<section class="hero">
 <div class="pair"><div class="row"><h1>城市诉件研判</h1><span class="headnote">模拟数据　/　${meta.date.replaceAll('-','.')} 快照</span></div><div class='headtools'>${btn('history','历史记录','history','subtle')}${btn('vault','存档 / 读档','save','subtle')}</div></div>
 <div id="inherit"></div>
 <div class="ask">${ic('spark')}<textarea id="q" rows="1" maxlength="320" aria-label="输入诉件问题" placeholder="输入问题，可查指标、查流转指引或起草核查单"></textarea>${btn('run','开始研判','spark','primary')}</div>
 <div class="examples"><small>试一试</small>${samples().map(([k],i)=>btn('demo'+i,k,'','case')).join('')}
 <label class="check push" style="${meta.browser?'display:none':''}"><input id="use" type="checkbox" ${usingLLM&&meta.model?'checked':''} ${meta.model?'':'data-missing disabled'}>${meta.browser?'浏览器分类':meta.model?'本地千问分类':'规则分类'}</label>
 ${meta.cloud?.configured?'<label class="check"><input id="cloud" type="checkbox" '+(cloudEnabled?'checked':'')+'>DeepSeek 按需规划</label>':''}
 <label class="check"><input id="sim" type="checkbox" ${simulate?'checked':''}>模拟首次超时</label>
 </div>${meta.browser?'<div class="browser-note">浏览器版使用 SQLite、TF-IDF 分类与规则重排，数据保存在当前浏览器。千问、BGE 和 LangGraph 运行于本机完整版。</div>':''}</section><div id="result"></div>`;
 if(meta.cloud){
  $('.hero').insertAdjacentHTML('beforeend','<div class="browser-note" id="budget">'+cloudTip()+'</div>');
  if($('#cloud'))$('#cloud').onchange=e=>{cloudEnabled=e.target.checked;if(cloudEnabled){usingLLM=false;$('#use').checked=false}};
 }
 setInput(current?.question||meta.sample);
 $('#q').oninput=autoHeight;
 $('#q').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();doAction('run').catch(err=>notify(err.message))}};
 $('#sim').onchange=e=>simulate=e.target.checked;$('#use').onchange=e=>{usingLLM=e.target.checked;if(usingLLM&&$('#cloud')){cloudEnabled=false;$('#cloud').checked=false}};
 if(arrival?.get('from')==='lab'&&meta.streets.includes(arrival.get('street'))){
  setInput(arrival.get('street')+'路灯故障，近7天有多少件？由谁负责？请拟一张核查单。');
  arrival=null;current=null;
  if(location.protocol!=='file:')window.history.replaceState(null,'',location.pathname);
  $('#result').textContent='已从设备实验室带入街道和报修类型。请核对后开始研判，设备读数未写入诉件库。';return;
 }
 if(current)renderRun();else return runTask(true)
}
async function runTask(initial=false,resume_context=null){
 let q=$('#q').value.trim();if(busy||!q)return notify('请等待当前任务完成并输入问题');
 let parent=follow&&current?current.id:null;
 busyState(true);
 let out=$('#result'),partial=[],complete=false;
 out.innerHTML=loading(usingLLM&&meta.model?'正在识别诉件类型，必要时调用本地千问…':'正在读取本地数据与指引…');
 try{
 const cloud=!!(cloudEnabled&&meta.cloud?.configured&&!initial&&!resume_context);
 const payload={role,question:q,parent,resume_context,simulate,llm:cloud||!!(usingLLM&&meta.model),policy:cloud?'deepseek':'auto'};
 const r=window.CivicBrowser?await window.CivicBrowser.run(payload):await fetch('/api/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
 if(!r.ok)throw Error('提交失败，请检查问题后重试');
 const reader=r.body.pipeThrough(new TextDecoderStream()).getReader();let buffer='';
 while(true){let {value,done}=await reader.read();if(done)break;buffer+=value;let pieces=buffer.split('\n\n');buffer=pieces.pop();
 for(let line of pieces){let [event,payload]=line.split('\n');let obj=JSON.parse(payload.slice(6));
 if(event==='event: failure')throw Error(obj);
 if(event==='event: step'){partial.push(obj);out.innerHTML='<div class="card">'+trace(partial)+'</div>'}
 if(event==='event: complete'){current=obj;complete=true;chart='trend';setInput(q);renderRun();sessionStorage.setItem('cl-'+role,current.id)}
 }}
 if(!complete)throw Error('连接中断，请到历史记录查看最后一次任务。')
 if(cloud)api('info'+chosen()).then(info=>{meta.cloud=info.cloud;if($('#budget'))$('#budget').innerHTML=cloudTip()}).catch(()=>{});
 }catch(err){out.innerHTML=no(esc(err.message)+'　'+btn('run','重新运行','redo'))}
 finally{busyState(false)}
}
function trace(items){
 return `<div class="pair">${title('trace','执行轨迹')}<small>${items.length} 个步骤</small></div><div class="trace">${items.map(e=>`<div class="step"><div class="stepicon ${e.state}">${ic(e.state==='ok'?'check':'stop')}</div><div><div class="pair"><h4>${esc(e.name)}</h4><small>${e.ms.toFixed(1)} ms</small></div><p>${esc(e.detail)}</p></div></div>`).join('')}</div>`
}
function draw(st){
 const compact=innerWidth<570,w=compact?470:730,h=compact?210:186,n=st.trend.length;
 let max=Math.max(4,...st.trend.flatMap(d=>[d.count,d.previous]));max=Math.ceil(max/4)*4;
 let x=i=>n===1?w/2:28+(w-59)*i/(n-1),y=v=>h-28-(h-46)*v/max;
 let parts=[];for(let j=0;j<=4;j++){let v=max*j/4;parts.push(`<path d="M28 ${y(v)}H${w-27}" stroke="#dee8e5" stroke-dasharray="4 4"/><text x="17" y="${y(v)+4}" text-anchor="end">${v}</text>`)}
 let line=k=>st.trend.map((d,i)=>(i?'L':'M')+x(i)+' '+y(d[k])).join(' ');
 parts.push(`<path d="${line('count')} L${x(n-1)} ${y(0)}H${x(0)}Z" fill="url(#shade)"/><path d="${line('previous')}" stroke="#9faebb" stroke-width="2.3" stroke-dasharray="6 6" fill="none"/><path d="${line('count')}" stroke="#008371" stroke-width="3.2" stroke-linejoin="round" fill="none"/>`);
 st.trend.forEach((d,i)=>{
 let label=(n<=8||i===n-1||i%Math.ceil(n/7)===0&&i<n-2);
 parts.push(`<circle cx="${x(i)}" cy="${y(d.previous)}" r="${n<12?3:1.7}" fill="#a9bac3"/><circle cx="${x(i)}" cy="${y(d.count)}" r="${n<12?4:3}" stroke="#008371" stroke-width="2" fill="white"/>`);
 if(label)parts.push(`<text x="${x(i)}" y="${h-4}" text-anchor="middle">${d.date.slice(5).replace('-','/')}</text>`);
 if(n<=8)parts.push(`<text x="${x(i)}" y="${y(d.count)-11}" style="fill:#007869;font-weight:bold" text-anchor="middle">${d.count}</text>`);
 let width=(w-59)/Math.max(n-1,1);
 parts.push(`<rect x="${Math.max(0,x(i)-width/2)}" y="0" width="${Math.min(w,x(i)+width/2)-Math.max(0,x(i)-width/2)}" height="${h}" fill="transparent" data-point="${i}"/>`)
 });
 return `<div class="canvas"><svg role="img" aria-label="两期每日受理件数" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="shade" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#10a98b" stop-opacity=".19"/><stop offset="1" stop-color="#10a98b" stop-opacity=".01"/></linearGradient></defs>${parts.join('')}</svg><div class="tooltip" hidden></div></div>`
}
function plot(){
 const st=current.stats;if(!st)return;
 let rankTitle=current.context.street?'街道全类别':'街道排名';
 $('#plot').innerHTML=`<div class="pair"><div class="row legend">${chart==='trend'?'<span>本期受理量</span><span>上期受理量</span>':'<small>'+(current.context.street?'该街道所有诉件类型':'同一主题下各街道受理量')+'</small>'}</div>${tabs({trend:'每日趋势',rank:rankTitle},chart)}</div>`+
 (chart==='trend'?draw(st):st.ranking.map(d=>`<div class="rank">${d.name}<div><i style="width:${100*d.count/Math.max(1,st.ranking[0].count)}%"></i></div><b>${d.count} 件</b></div>`).join(''));
 let c=$('.canvas');if(c){let tip=$('.tooltip');c.onpointermove=e=>{let i=e.target.dataset.point;if(i==null){tip.hidden=true;return}let d=st.trend[i];tip.hidden=false;tip.textContent=d.date+'\n本期 '+d.count+' 件  /  上期 '+d.previous+' 件';tip.style.left=Math.max(0,Math.min(c.offsetWidth-tip.offsetWidth,e.clientX-c.getBoundingClientRect().left+12))+'px'};c.onpointerleave=()=>tip.hidden=true}
}
function metric(k,v,u='',cl=''){return `<div class="metric"><small>${k}</small><div class="number"><b class="${cl}">${v}</b><small>${u}</small></div></div>`}
function statsBox(st){
 return `<div class="metrics">${metric('本期受理',st.total,'件','highlight')}${metric('上期受理',st.previous,'件')}${metric('环比变化',st.change==null?'—':(st.change>0?'+':'')+st.change,st.change==null?'':'%',st.change>0?'up':'highlight')}${metric('办结率',st.total?st.rate:'—',st.total?'%':'')}</div>
 <div id="plot" class="plot"></div>`
}
function citation(d,i){
 return `<details class="cite" ${i===0?'open':''}><summary><span class="idx">0${i+1}</span><strong>${esc(d.title)} · ${esc(d.section)}</strong>${pill(d.version)}<small>${d.date} 生效</small>${ic('down')}</summary><p>${esc(d.text)}</p><small>${esc(d.source)}　·　${esc(d.id)} ${d.cosine!=null?'　·　向量相似度 '+d.cosine:''}</small></details>`
}
function draftBox(r){
 let d=r.draft,ok=r.status==='pending',label=ok?'核查单草稿':r.order?'核查单回执':'核查单记录';
 if(!d?.team)return `<section class="card draft">${title('list','下一步')}<p class="resultText">${r.context.pending?'补充缺失条件即可继续这次研判。':r.status==='done'?'可在原有查询条件上追问，或明确街道和主题后起草核查单。':'本次已暂停，没有创建核查单。'}</p><div class="actions">${r.context.pending?btn('supply','补充条件','chat','primary'):r.status==='done'&&r.context.topic?btn('draft','起草核查单','file','primary'):btn('demo0','试试完整案例','play','plain')}</div></section>`;
 return `<section class="card draft"><div class="pair">${title('list',label)}${badge(r.status)}</div><div class="draft-name">${esc(d.title)}</div>
 ${attr('建议转交',d.team)}${attr('首次反馈',d.hours+' 个自然小时内')}${attr('流转依据','城市诉件流转指引 '+d.version)}
 ${ok?`<div class="actions">${btn('cancel','取消','','plain')}${btn('approve','确认创建','check','primary')}</div><div class="confirmHint">确认后仅写入本机，不向外派单</div>`:r.order?`${attr('本地编号',r.order.code)}<div class="actions">${btn('orders','查看核查单','list','plain')}</div>`:'<p class="resultText">未写入核查单。</p>'}</section>`
}
function renderRun(){
 const r=current,st=r.stats,c=r.context;
 const subtitle=st?st.start.slice(5).replace('-','/')+' – '+st.end.slice(5).replace('-','/')+'　近 '+c.days+' 天':'';
 $('#result').innerHTML=`<div class="grid"><div class="stack">
 <section class="card"><div class="pair"><div class="chartTitle">${title('chart',r.status==='clarify'?'需要进一步确认':'研判结果')}${c.street?pill(c.street):st?pill('全市'):''}${c.topic?pill(meta.topics[c.topic]):''}</div><small>${subtitle}</small></div>
 <p class="resultText">${esc(r.answer)}</p>${st?statsBox(st):''}
 <div class="row bottom">${btn('follow','沿用条件追问','chat')}${st?btn('sql','查看 SQL','db'):''}${st&&meta.model?btn('summary','千问交接摘要','spark'):''}${btn('export','导出研判','save','link push')}</div></section>
 ${r.docs?.length?`<section class="card"><div class="pair">${title('book','引用依据')}<small>已按角色和版本筛选</small></div>${r.docs.map(citation).join('')}</section>`:''}
 </div><aside class="stack">${draftBox(r)}<section class="card">${trace(r.trace)}<div class="cite"><small>任务编号　${r.id.slice(0,10)}　</small>${btn('json','查看详情')}</div></section></aside></div>`;
 if(st)plot()
}
async function knowledge(){
 main.innerHTML=head('知识库','当前身份可查 '+meta.count+' 个有效段落，旧版指引已在检索前排除。',pill(meta.engine))+
 `<section class="card filters"><div class="ask">${ic('search')}<input id="kbq" placeholder="按语义检索，如“清洁点堆着好几袋生活废物，受理给哪组？”" maxlength="240" aria-label="知识库问题">${btn('kbsearch','检索','','primary')}</div>
 <div class="row">${btn('kbreset','全部指引','','case')}${btn('kb1','施工噪声时限','','case')}${btn('kb2','路灯登记材料','','case')}${btn('kb3','环比统计口径','','case')}${btn('kb4','内部督办','','case')}<label class="check push"><input id="bm25" type="checkbox">只用 BM25</label></div></section>
 <div id="knowledge"></div>`;
 $('#kbq').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)search().catch(err=>notify(err.message))};
 $('#bm25').onchange=()=>search().catch(err=>notify(err.message));await search()
}
let searchId=0;
async function search(){
 let id=++searchId,k=$('#knowledge'),q=$('#kbq').value.trim();kbBase=$('#bm25').checked;k.innerHTML=loading('正在检索…');
 let r=await api('knowledge'+chosen()+'&q='+encodeURIComponent(q)+'&baseline='+kbBase);
 if(id!==searchId||page!=='book')return;docs=r;
 k.innerHTML=docs.length?'<div class="tiles">'+docs.map((d,i)=>`<article class="card doc"><div class="pair"><div class="row"><h3>${esc(d.section)}</h3>${pill(d.version)}</div><span class="pill gray">${d.scope==='supervisor'?'主管可见':'全员可见'}</span></div>
 <p class="passage">${esc(d.text)}</p><small>${esc(d.title)}　·　${d.date} 生效</small>
 <div class="pair meta"><code>${esc(d.id)}</code>${q?'<span>'+(kbBase?'BM25 ':'重排分 ')+d.score+'</span>':''}${btn('doc'+i,'查看出处')}</div></article>`).join('')+'</div>':no('当前角色下未检索到合适依据，可尝试其他问法。')
}
async function orders(){
 let target=++viewId;main.innerHTML=head('核查单','仅展示当前身份确认创建的本地记录。演示核查单不改变历史统计快照。',btn('history','全部研判历史','history','plain'))+'<div id="orders">'+loading('正在查询…')+'</div>';
 let a=await api('orders'+chosen());if(target!==viewId)return;
 $('#orders').innerHTML=a.length?'<section class="card">'+a.map(o=>`<button class="listrow" data-do="load:${o.run_id}"><div><p><b>${esc(o.title)}</b>　${pill(o.team)}</p><small>${o.code}　·　${o.created.replace('T',' ')}　·　首次反馈 ${o.hours} 小时内</small></div><span class="link">查看研判</span></button>`).join('')+'</section>':no('尚无核查单。请在研判工作台确认一张草稿。　'+btn('home','前往研判','desk'))
}
async function evaluation(refresh=false){
 let target=++viewId;
 main.innerHTML=head('检索评测','同一组人工编写的问题，对比关键词基线和增强检索。',btn('rerun','重新评测','redo','primary'))+'<div id="scores">'+loading('正在逐条运行两组检索…')+'</div>';
 if(!evalData||refresh)evalData=await api('evaluate');
 if(target!==viewId)return;
 let {baseline:b,enhanced:a,total:n,ms,engine}=evalData;
 $('#scores').innerHTML=`<div class="stack"><div class="card"><div class="pair">${title('chart','本地开发集 · '+n+' 道题')}${pill('两组用时 '+ms+' ms')}</div>
 <div class="tablebox"><table><thead><tr><th>检索方案</th><th>前三命中数</th><th>Hit@3</th><th>MRR@3</th></tr></thead><tbody>
 ${[b,a].map((v,i)=>`<tr><td>${i?esc(engine):'BM25'}</td><td><b>${Math.round(n*v.hit3)} / ${n}</b></td><td>${(100*v.hit3).toFixed(1)}%</td><td>${v.mrr.toFixed(3)}</td></tr>`).join('')}</tbody></table></div>
 <p class="passage">每题标注一个目标段落。Hit@3 看目标是否进入前三，MRR@3 将名次取倒数后求平均，未进前三记为 0。</p>
 <small>该题集参与了规则调整。结果仅用于检索回归，不代表真实用户满意度或任务成功率。两组使用同样的角色与有效期过滤，均不传入标准主题。</small></div>
 <div class="card"><div class="pair row">${title('list','逐题复盘')}${tabs({all:'全部',better:'排名提升',miss:'增强未命中'},evalFilter)}</div>
 <div id="cases" class="tablebox"></div></div></div>`;
 showCases()
}
function showCases(){
 let rows=evalData.cases.map((c,i)=>({...c,i})).filter(c=>evalFilter==='all'||(evalFilter==='miss'?!c.enhanced_rank:(c.enhanced_rank||4)<(c.baseline_rank||4)));
 let rank=n=>n?'第 '+n+' 位':'未命中';
 $('#cases').innerHTML='<table><thead><tr><th>问题</th><th>标注段落</th><th>BM25</th><th>增强检索</th><th>查看</th></tr></thead><tbody>'+rows.map(c=>`<tr class="${c.enhanced_rank?'':'failed'}"><td>${esc(c.query)}</td><td><code>${esc(c.expected)}</code></td><td>${rank(c.baseline_rank)}</td><td>${rank(c.enhanced_rank)}</td><td>${btn('case'+c.i,'详情')}</td></tr>`).join('')+'</tbody></table>'+(rows.length?'':no('本轮没有符合此条件的题目。'))
}
async function show(p){
 ++viewId;page=p;$('#nav').innerHTML=Object.entries(pages).map(([k,v])=>btn('page:'+k,v,k,k===p?'active':'')).join('');
 if(p==='desk')return workspace();if(p==='book')return knowledge();if(p==='list')return orders();if(p==='chart')return evaluation()
}
async function loadRun(id){
 let r=await api('task/'+id+chosen());modal.close();current=r;chart='trend';sessionStorage.setItem('cl-'+role,id);await show('desk');window.scrollTo(0,0)
}
async function historyList(){
 let a=await api('history'+chosen());
 dialog('研判历史',a.length?a.map(r=>`<button class="listrow" data-do="load:${r.id}"><div><p>${esc(r.question)}</p><small>${r.created.replace('T',' ')}　·　${r.id.slice(0,10)}</small></div>${badge(r.status)}</button>`).join(''):no('暂无记录'))
}
function exportRun(){
 let r=current;
 let md=['# 澄见 · 城市诉件研判','虚构演示数据，快照日 '+meta.date,'## 问题',r.question,'## 研判意见',r.answer,'## 执行状态',names[r.status]+(r.order?' / '+r.order.code:''),'## 依据',...(r.docs||[]).map(d=>'**'+d.title+' · '+d.section+' '+d.version+'**\n\n'+d.text+'\n\n'+d.id+' / '+d.date),'## 执行轨迹',r.trace.map(x=>'- '+x.name+' · '+x.detail+' · '+x.ms+' ms').join('\n')];
 if(r.stats)md.push('## 统计口径与只读查询',r.stats.start+' 至 '+r.stats.end+'，对比相邻等长上期。','    '+r.stats.sql.split('\n').join('\n    '), JSON.stringify(r.stats.params));
 let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([md.join('\n\n')],{type:'text/markdown;charset=utf-8'}));a.download='CivicLens-'+r.id.slice(0,8)+'.md';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
async function doAction(k){
 if(k==='close')return modal.close();if(busy)return;
 if(k.startsWith('page:'))return show(k.slice(5));
 if(k.startsWith('demo')){setInput(samples()[+k.slice(4)][1]);return runTask()}
 if(k.startsWith('load:'))return loadRun(k.slice(5));
 if(k.startsWith('doc')){
 let d=docs[+k.slice(3)];
 return dialog('来源详情',`<h3>${esc(d.title)} · ${esc(d.section)}</h3><p>${esc(d.text)}</p>${attr('Markdown 文件',d.source)}${attr('生效日期',d.date)}${attr('段落编号',d.id)}${attr('版本',d.version)}${d.bm25!=null?attr('BM25 分值',d.bm25)+attr('向量余弦相似度',d.cosine??'未使用')+attr('融合分值',d.rrf)+attr('最终重排分值',d.score):''}`)
 }
 if(k.startsWith('case')){
 let c=evalData.cases[+k.slice(4)];
 return dialog('检索复盘',`<h3>${esc(c.query)}</h3>${attr('模拟身份',c.role==='operator'?'受理员':'主管')}${attr('应命中',c.expected)}
 ${attr('基线前三',c.baseline_ids.join(' → ')||'无结果')}${attr('增强前三',c.enhanced_ids.join(' → ')||'无结果')}
 <p>${!c.enhanced_rank?(c.enhanced_ids.length?'有候选，目标段落未进前三。应先检查主题识别和排序权重。':'增强检索没有返回候选。可核对主题别名和相似度阈值，再补充独立问法验证误召回。'):'可以对比原始问题和命中段落，检查排名变化是否合理。'}</p>`)
 }
 if(k==='vault')return vault();if(k==='run')return runTask();if(k==='history')return historyList();
 if(k==='orders')return show('list');if(k==='home')return show('desk');
 if(k==='follow'||k==='supply'){setInput('',true);$('#q').placeholder=k==='supply'?'例如，江湾街道':'例如，改成近14天呢？';$('#q').focus();return}
 if(k==='clear'){setInput($('#q').value);return}
 if(k==='draft'){setInput('请生成一张核查单。',true);return runTask()}
 if(k==='rank'||k==='trend'){chart=k;return plot()}
 if(k==='export')return exportRun();
 if(k==='sql'){
 let s=current.stats;
 return dialog('本次只读查询',`<p>按受理日期计数，对比紧邻上期。未结逾期指截至快照日未办结且到期日早于快照日的诉件。</p>${attr('全部合成记录',s.size+' 件')}${attr('本期已办结',s.closed+' 件')}${attr('未结逾期',s.overdue+' 件')}<pre>${esc(s.sql)}</pre><h4>绑定参数</h4><pre>${esc(JSON.stringify(s.params))}</pre><small>固定查询模板，模型不直接编写或执行 SQL。</small>`)
 }
 if(k==='json')return dialog('任务快照','<pre>'+esc(JSON.stringify(current,null,2))+'</pre>');
 if(k==='approve'||k==='cancel'){
 busyState(true);try{current=await api('task/'+current.id+'/decision',{role,accept:k==='approve'});renderRun();notify(current.order?'已创建本地核查单 '+current.order.code:current.status==='cancelled'?'草稿已取消，未创建核查单':current.answer)}finally{busyState(false)}return
 }
 if(k==='summary'){
 dialog('千问交接摘要',loading('本地模型正在整理两句摘要…'));let id=current.id;
 try{let x=await api('task/'+id+'/summary'+chosen(),{});if(modal.open&&id===current.id&&modal.querySelector('.loading'))dialog('千问交接摘要',`<small>${esc(x.model)}　·　${x.ms} ms</small><p>${esc(x.ok?x.text:x.reason)}</p><small>模型只能在核准事实范围内调整句式和顺序。这段文字不改变派单状态。</small>`)}
 catch(err){modal.close();throw err}return
 }
 if(k.startsWith('kb')){let preset={kbreset:'',kb1:'施工噪声由谁负责，多久反馈？',kb2:'路灯故障登记材料',kb3:'环比增长率怎么算？',kb4:'施工噪声的内部督办要求'};if(k in preset)$('#kbq').value=preset[k];return search()}
 if(k==='rerun')return evaluation(true);
 if(['all','better','miss'].includes(k)){evalFilter=k;return evaluation()}
}
document.addEventListener('click',e=>{let button=e.target.closest('[data-do]');if(button)doAction(button.dataset.do).catch(err=>notify(err.message));if(e.target===modal&&e.clientX<modal.getBoundingClientRect().left)modal.close()});
async function init(){
 let id=++viewId;main.innerHTML=loading('正在载入本地指引…');
 try{
 meta=await api('info'+chosen());if(id!==viewId)return;
 if(meta.browser){$('.running').innerHTML='<i></i>浏览器版';usingLLM=false;}
 $('#status').textContent=meta.size.toLocaleString('zh-CN')+' 条合成记录　·　'+meta.engine;
 current=null;let last=sessionStorage.getItem('cl-'+role);if(last)current=await api('task/'+last+chosen()).catch(()=>null);
 if(id===viewId)await show(page)
 }catch(err){main.innerHTML=no(esc(err.message)+'　'+btn('home','返回工作台'))}
}
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=ic(el.dataset.icon));
$('#role').onchange=e=>{role=e.target.value;init()};
window.addEventListener('resize',()=>{autoHeight();if($('#plot'))plot()});
init();
