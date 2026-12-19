'use strict';
(()=>{
 const $=id=>document.getElementById(id),demo=document.body.hasAttribute('data-preview');
 const cart=new Map(),icons=['cat','dog','food','bath','toy','care','fish','bag'];
 const money=n=>'¥'+(n/100).toFixed(2);
 let items=[],category='全部',editing=true,key='',locked=false,fetched=false;
 function el(tag,value,cls){const p=document.createElement(tag);if(value!==undefined)p.textContent=value;if(cls)p.className=cls;return p}
 function btn(value,title,action){const b=el('button',value);b.setAttribute('aria-label',title);b.onclick=action;return b}
 function rows(){return [...cart.values()].map(({p,q})=>({id:p.id,qty:q,version:p.version,price:p.price}))}
 function total(){return [...cart.values()].reduce((s,o)=>s+o.q*o.p.price,0)}
 function set(p,q){
  if(!q)cart.delete(p.id);
  else if(q>99||(p.kind==='goods'&&q>p.stock)||(!cart.has(p.id)&&cart.size>=20)){
   $('note').textContent='库存不足或已达每种 99 件、每单 20 种的上限。';return;
  }else cart.set(p.id,{p,q});
  key='';$('note').textContent='';basket();
 }
 function basket(){
  $('lines').replaceChildren();let count=0;
  for(const {p,q} of cart.values()){
   count+=q;const line=el('div',undefined,'line'),head=el('div',undefined,'between'),step=el('div',undefined,'step');
   head.append(el('span',p.name),el('b',money(q*p.price)));
   step.append(btn('−','减少'+p.name,()=>set(p,q-1)),el('b',q+' '+p.unit),btn('＋','增加'+p.name,()=>set(p,q+1)));
   line.append(head,step);$('lines').append(line);
  }
  $('count').textContent=count?'· '+count+' 件':'';$('total').textContent=money(total());$('done').disabled=!count||!fetched;
  $('jump').textContent='查看选购袋　'+count+' 件　'+money(total());$('jump').hidden=!count;
  $('clear').disabled=!count;
 }
 function render(){
  $('cats').replaceChildren();$('items').replaceChildren();
  for(const c of ['全部',...new Set(items.map(x=>x.category))]){
   const b=btn(c,c,()=>{category=c;render()});b.setAttribute('aria-pressed',String(c===category));$('cats').append(b);
  }
  const search=$('find').value.toLowerCase().trim();
  for(const p of items.filter(p=>(category==='全部'||p.category===category)&&(p.name+p.id).toLowerCase().includes(search))){
   const a=el('article'),pic=el('figcaption'),foot=el('div',undefined,'between');
   const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),use=document.createElementNS(svg.namespaceURI,'use');
   use.setAttribute('href','#art-'+(icons.includes(p.icon)?p.icon:'cat'));svg.setAttribute('aria-hidden','true');svg.setAttribute('viewBox','0 0 112 94');svg.append(use);pic.append(svg);
   const add=btn('＋','加入'+p.name,()=>set(p,(cart.get(p.id)?.q||0)+1));add.disabled=!fetched||p.stock===0;
   foot.append(el('b',money(p.price)),add);
   a.append(pic,el('h3',p.name),el('small',p.category+' · '+(p.kind==='service'?'按'+p.unit+'收费':p.stock?'余 '+p.stock+' '+p.unit:'暂时售罄')),foot);
   $('items').append(a);
  }
  if(!$('items').childElementCount)$('items').append(el('p','这里暂时没有匹配的商品。'));
  basket();
 }
 async function load(){
  $('reload').disabled=true;fetched=false;basket();
  try{
   const data=demo?window.PawSample:await (await fetch('/api/catalog',{cache:'no-store'})).json();
   if(!Array.isArray(data?.items))throw Error();
   items=data.items;$('shop').textContent=data.shop;category='全部';fetched=true;
   $('note').textContent=cart.size?'价目已刷新。请重新选择商品，以免使用上次的价格。':'';
   cart.clear();key='';render();
  }catch{$('note').textContent='价目加载失败，请检查门店服务后刷新。';render()}
  finally{$('reload').disabled=false}
 }
 $('find').oninput=render;
 $('reload').onclick=()=>{if(!cart.size||confirm('刷新价目会清空选购袋，继续吗？'))load()};
 $('clear').onclick=()=>{cart.clear();key='';basket()};
 $('done').onclick=()=>{
  if(!fetched||!cart.size)return;
  editing=true;$('prompt').textContent=demo?'练习核价':'到店结账 · 确认选购';
  $('review').className='';$('review').textContent=[...cart.values()].map(({p,q})=>p.name+' × '+q+'　'+money(p.price*q)).join('\n')+'\n\n合计　'+money(total());
  $('tip').textContent=demo?'样品预览，不会提交到店铺。':'确认后生成取单码，未付款、不锁定库存。';
  $('submit').hidden=demo;$('back').textContent='返回';$('confirm').showModal();
 };
 $('back').onclick=()=>{if(!locked)$('confirm').close()};
 $('confirm').oncancel=e=>{if(locked)e.preventDefault()};
 $('submit').onclick=async()=>{
  if(locked||demo||!editing)return;
  locked=true;$('submit').disabled=$('back').disabled=true;
  try{
   if(!key)key=crypto.randomUUID();
   const r=await fetch('/api/quotes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({items:rows(),requestId:key}),signal:AbortSignal.timeout(9000)});
   const data=await r.json();
   if(!r.ok){$('tip').textContent=data.error||'请刷新价目后再试。';if(r.status===409)key='';return}
   if(data.total!==total()||!/^\d{6}$/.test(data.code))throw Error();
   editing=false;$('submit').hidden=true;$('prompt').textContent='给店员看这 6 位数字';
   $('review').className='code';$('review').textContent=data.code;$('back').textContent='知道了';
   $('tip').textContent='合计 '+money(data.total)+'，有效至 '+new Date(data.expires*1000).toLocaleTimeString()+'。请到收银台结账。';
   $('note').textContent='上一次取单码 '+data.code+' · '+money(data.total)+' · 到店结账，有效至 '+new Date(data.expires*1000).toLocaleTimeString();
   key='';cart.clear();basket();
  }catch{$('tip').textContent='暂时未收到结果。请保持选购内容不变并重试。'}
  finally{locked=false;$('submit').disabled=$('back').disabled=false}
 };
 if(demo){
  $('mode').textContent='个人作品　⁄　样品预览';$('explain').textContent='自己配一单，试试商品和洗护一起计价。';
  $('details').textContent='此页只演示选购。电脑版可管理价格、取单和收银。';
  $('done').textContent='查看模拟清单';
  $('footer').replaceChildren();for(const [to,name]of [['./guide.html','如何开店和用微信'],['../agent/index.html','助手核对日结'],['../index.html','返回澄见']]){
   const a=el('a',name);a.href=to;$('footer').append(a)
  }
 }
 load();
})();
