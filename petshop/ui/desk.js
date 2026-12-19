'use strict';
// This screen talks only to the companion SQLite service. The browser's cart is
// a proposal. The server is responsible for prices, availability and permissions.
(() => {
 const $ = id => document.getElementById(id);
 const app = $('app'), modal = $('modal');
 const icons = {cat:'猫咪',dog:'狗狗',food:'食盆',bath:'洗护',toy:'玩具',care:'梳子',fish:'鱼干',bag:'粮袋'};
 const menu = {
   register:['收银台','register'], bills:['订单与日结','bill'],
   catalog:['商品与服务','box'], settings:['门店设置','settingsIcon']
 };
 const labels = {admin:'管理员',cashier:'店员'};
 const storageKey = 'pawdesk.pending.v1';
 let session = {}, db, view = 'register', authRole = 'admin', busy = false;
 let cart = [], quote = null, category = '', query = '', filter = 'all', toastId, draft = null;
 const admin = () => session.role === 'admin';
 const esc = value => String(value ?? '').replace(/[&<>"']/g, c =>
   ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
 const attr = esc;
 const money = n => (n < 0 ? '−' : '') + '¥' + (Math.abs(n)/100).toFixed(2);
 function cents(v, max = 99999999999) {
   const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(String(v).trim());
   if(!m) return null;
   const n = Number(m[1])*100 + Number((m[2] || '').padEnd(2,'0'));
   return Number.isSafeInteger(n) && n <= max ? n : null;
 }
 const svg = (id,cls='line') => `<svg aria-hidden="true" class="${cls}"><use href="#${id}"/></svg>`;
 function picture(icon) {
   const k = Object.hasOwn(icons,icon) ? icon : 'bag';
   return `<span class="pic p-${k}">${svg(k,'art')}</span>`;
 }
 function brand() {
   return `<div class="brand"><span>${svg('paw','art')}</span><b>${esc(session.shop || '爪印小店')}</b></div>`;
 }
 const btn = (act, caption, cls='light',id='',extra='') =>
   `<button type="button" class="${cls}" data-act="${act}" data-id="${attr(id)}" ${extra}>${caption}</button>`;
 const submit = label => `<button type="submit" class="primary">${label}</button>`;
 const input = (name,label,value='',extra='') =>
   `<label><span>${label}</span><input name="${name}" value="${attr(value)}" ${extra}></label>`;
 function notice(message, error=false) {
   const n = modal.open ? $('modalNote') : $('notice');
   n.classList.toggle('error',error);
   n.textContent = message;
   n.hidden = false;
   if(!modal.open) {
     clearTimeout(toastId);
     toastId = setTimeout(()=>{n.hidden=true},error?6200:3000);
   }
 }
 function dialog(title, body, cls='') {
   $('notice').hidden = true;
   modal.className = cls;
   modal.innerHTML = `<div class="modalTop"><h2 id="modalTitle">${title}</h2>${btn('close',svg('cross'),'square','','aria-label="关闭"')}</div>
     ${body}<p id="modalNote" role="status" hidden></p>`;
   if(!modal.open) modal.showModal();
   const first = modal.querySelector('[autofocus]');
   if(first) first.focus();
 }
 function close() {
   modal.close();
   modal.innerHTML = '';
 }
 modal.addEventListener('cancel',e=>{e.preventDefault();if(!busy) close()});
 async function request(path, data) {
   const opts = {cache:'no-store', credentials:'same-origin', redirect:'error'};
   if(data !== undefined) {
     opts.method = 'POST';
     opts.headers = {'Content-Type':'application/json','X-CSRF':session.csrf || ''};
     opts.body = JSON.stringify(data);
   }
   const stop = new AbortController(), timer = setTimeout(()=>stop.abort(),16000);
   try {
     const r = await fetch('/api/'+path, {...opts,signal:stop.signal});
     const value = await r.json();
     if(!r.ok) {
       const err = Error(value.error || '操作未完成，请检查输入后重试。');
       err.status = r.status;
       throw err;
     }
     return value;
   } catch(e) {
     if(e.status) throw e;
     throw Error('没有收到门店服务的有效响应，请检查启动窗口和网络。');
   } finally { clearTimeout(timer); }
 }
 async function run(fn) {
   if(busy) return;
   busy = true;
   document.body.setAttribute('aria-busy','true');
   try { await fn(); }
   catch(e) {
     if((e.status===401 || e.status===403) && session.role) {
       close(); reset();
       session = {shop:session.shop};
       try { await boot(); } catch { disconnected(); }
       notice('登录状态已变更，请确认当前账号再操作。',true);
     } else {
       if(!$('auth') && !session.role && !db) disconnected();
       notice(e.message,true);
     }
   } finally { busy=false; document.body.removeAttribute('aria-busy'); }
 }
 function reset() {
   cart=[];quote=null;db=null;view='register';draft=null;
   category=query='';filter='all';
 }
 function disconnected() {
   app.innerHTML = `<div class="center"><h2>暂时连不上门店服务</h2><p>请确认收银程序已启动。</p>${btn('boot','重新连接','primary')}</div>`;
 }
 function auth() {
   const {setup,local,cashier} = session;
   const roleTabs = ['admin','cashier'].map(k=>btn('role',labels[k],authRole===k?'selected':'',k,
     `aria-pressed="${authRole===k}" ${k==='cashier' && !cashier?'disabled':''}`)).join('');
   app.innerHTML = `<main class="entry">
    <div class="window">
     <div class="welcome">
      ${brand()}<div class="awning"></div>
      <div class="duo">${svg('cat','art')}${svg('dog','art')}</div>
      <div class="sign">今日营业中　·　欢迎小爪子</div>
     </div>
     <section class="lock">
      <small>爪印小店　/　门店工作台</small>
      <h1>${setup ? '开一家自己的店' : '欢迎回来'}</h1>
      ${setup && !local ? '<p>请先在门店主机上打开工作台，设置管理员密码。</p>' :
      `<form id="auth">
       ${setup?input('shop','店名',session.shop||'爪印小店','required maxlength="30" autofocus'):
         '<div class="tabs">'+roleTabs+'</div>'}
       ${input('password',setup?'管理员密码':labels[authRole]+'密码','',
          'type="password" required minlength="8" maxlength="96" placeholder="至少 8 位" '+(setup?'autocomplete="new-password"':'autocomplete="current-password" autofocus'))}
       ${setup?input('again','确认管理员密码','','type="password" required minlength="8" maxlength="96" autocomplete="new-password"'):''}
       ${setup?'<label><input type="checkbox" name="sample" checked> 使用 10 项样品练习，正式开店请取消</label>':''}
       ${submit(setup?'设置密码并开店':'进入工作台')}
       <small>${setup?'请妥善保管密码。店员密码可稍后在门店设置中单独配置。':cashier?'顾客无需登录，直接浏览商品即可。':'管理员可在门店设置中启用店员登录。'}</small>
      </form>`}
      <a href="/index.html">打开顾客选购页 ↗</a>
     </section>
    </div>
   </main>`;
   app.querySelector('[autofocus]')?.focus();
 }
 async function boot() {
   reset();
   session = await request('session');
   if(session.role) await enter();
   else auth();
 }
 async function enter() {
   reset();
   if(!session.role){auth();return}
   try { db = await request('desk'); } catch(e){disconnected();throw e}
   render();
   if(pending()) retryDialog();
 }
 async function refresh() {
   db = await request('desk');
   render();
 }
 function heading(title, sub, right='') {
   return `<div class="heading"><div><h1>${title}</h1><small>${sub}</small></div><div class="actions">${right}</div></div>`;
 }
 function render() {
   const tabs = Object.entries(menu).filter(([key])=>admin() || key==='register' || key==='bills');
   const active = key => view===key ? 'on' : '';
   const bar = tabs.map(([key,[label,icon]])=>btn('view',svg(icon)+label,active(key),key,`aria-pressed="${view===key}"`)).join('');
   document.title = menu[view][0]+' · '+session.shop;
   app.innerHTML = `<header><div class="bar">${brand()}<nav>${bar}</nav>
     <div class="user"><a href="/index.html" target="_blank" rel="noopener">顾客页 ↗</a>
       <span>${labels[session.role]}</span>${btn('logout','退出','link')}</div></div></header>
     <main class="work">
       ${pending()?`<div class="warn strip">有一笔收银等待核实，请先检查订单再操作。${btn('pending','查看待确认收银')}</div>`:''}
       <div id="view"></div>
     </main>`;
   if(view==='register'||view==='catalog') catalog();
   if(view==='bills') bills();
   if(view==='settings') settings();
 }
 const refreshButton = () => btn('refresh',svg('refresh')+'刷新','light');
 const itemById = id => db.items.find(i=>i.id===id);
 const orderById = id => db.orders.find(o=>o.id===id);
 const available = i => i.active!==false && (i.kind==='service'||i.stock>0);
 function catalog(){
   const sell = view==='register';
   const items = db.items.filter(i=>!sell||i.active!==false);
   const cats = [...new Set(items.map(i=>i.category))];
   if(!cats.includes(category)) category='';
   const filters = ['',...cats].map(k=>btn('category',esc(k||'全部'),category===k?'selected':'',k,`aria-pressed="${category===k}"`)).join('');
   $('view').innerHTML=`<div class="${sell?'split':''}"><section>
    ${heading(menu[view][0],esc(db.summary.date)+'　·　'+items.length+' 项商品与服务',
       refreshButton()+(sell?btn('quote',svg('scan')+'取单','green','',quote?'disabled':''):btn('new','＋ 新增','primary')))}
    <div class="find">
     <label class="search">${svg('glass')}<input id="search" type="search" value="${attr(query)}" maxlength="64" autocomplete="off"
        placeholder="${sell?'搜索商品或服务，扫描条码后按回车':'搜索名称、分类或货号'}" aria-label="搜索名称、分类或货号"></label>
     ${sell?'':`<select id="filter" aria-label="筛选商品状态">
       ${[['all','全部状态'],['live','已上架'],['low','余量 ≤ 3'],['off','已下架']].map(([k,t])=>`<option value="${k}" ${filter===k?'selected':''}>${t}</option>`).join('')}
      </select>`}
    </div>
    <div class="cats">${filters}</div><div id="products"></div>
    </section>${sell?'<aside class="cart" id="cart"></aside><div id="jump"></div>':''}</div>`;
   drawProducts();
   if(sell) drawCart();
 }
 function matches() {
   const q=query.trim().toLowerCase(), sell=view==='register';
   return db.items.filter(i=>(!sell||i.active!==false) && (!category||category===i.category)
    && (sell||filter==='all'||(filter==='off'?!i.active:filter==='live'?i.active:i.active&&i.kind==='goods'&&i.stock<=3))
    && [i.name,i.id,i.category].some(x=>x.toLowerCase().includes(q)));
 }
 function stock(i) {
   return i.kind==='service'?'服务':i.stock>0?'余 '+i.stock+i.unit:'已售罄';
 }
 function drawProducts() {
   const list=matches();
   if(!list.length) {
     $('products').innerHTML='<div class="empty">'+svg('glass')+'<p>这里没有匹配的商品</p>'+btn('resetFilter','查看全部')+'</div>';
     return;
   }
   if(view==='register') {
     $('products').innerHTML='<div class="shelf">'+list.map(i=>{
       const qty=cart.find(row=>row.id===i.id)?.qty||0;
       const off=quote||!available(i)||qty>=99||(i.kind==='goods'&&qty>=i.stock);
       return btn('add',`${picture(i.icon)}
        <span class="itemText"><b>${esc(i.name)}</b><small>${esc(stock(i))}</small>
        <span class="price">${money(i.price)} <small>/ ${esc(i.unit)}</small></span></span>
        <span class="plus">${qty||'+'}</span>`,'product'+(qty?' picked':''),i.id,off?'disabled':'');
     }).join('')+'</div>';
     return;
   }
   $('products').innerHTML='<div class="table">'+list.map(i=>`
     <div class="productRow">${picture(i.icon)}<div class="name"><b>${esc(i.name)}</b><small>${esc(i.id)}　·　${esc(i.category)}</small></div>
       <div class="rate">${money(i.price)} / ${esc(i.unit)}</div>
       <div class="stock">${esc(stock(i))}</div>
       <div class="state ${i.active?'':'off'}">${i.active?'已上架':'已下架'}</div>
       ${btn('edit','编辑','light',i.id)}
     </div>`).join('')+'</div>';
 }
 function scan(){
   const value=query.trim();
   if(!value) return;
   const item=db.items.find(i=>i.active!==false&&i.id===value);
   const list=matches();
   const id=item?.id || (list.length===1 ? list[0].id : null);
   if(!id) throw Error('请检查条码，或从列表中选定一个商品。');
   if(view==='catalog')return editor(itemById(id));
   add(id);
   query='';category='';catalog();$('search').focus();
 }
 const count = () => cart.reduce((sum,i)=>sum+i.qty,0);
 const total = () => cart.reduce((sum,i)=>sum+i.qty*i.price,0);
 function stale() {
   return cart.some(row=>{
     const i=itemById(row.id);
     return !i||!available(i)||i.price!==row.price||i.name!==row.name||i.unit!==row.unit||(i.kind==='goods'&&row.qty>i.stock);
   }) || (quote && Date.now()>=quote.expires*1000);
 }
 function add(id,delta=1) {
   if(quote)throw Error('顾客选购单已锁定。请先放弃取单，再手工添加。');
   const i=itemById(id), row=cart.find(item=>item.id===id);
   if(delta>0){
     if(!i||!available(i))throw Error('商品不可售，请刷新。');
     if(!row&&cart.length>=20)throw Error('一单最多 20 种商品或服务。');
     if(row&&(row.price!==i.price||row.name!==i.name||row.unit!==i.unit))throw Error('商品已变更，请移除后重新添加。');
     if(row?.qty>=99||(i.kind==='goods'&&(row?.qty||0)>=i.stock)) throw Error('已达到库存或每项 99 的上限。');
   }
   if(row)row.qty+=delta;
   else if(delta>0)cart.push({id,qty:1,price:i.price,version:i.version,name:i.name,unit:i.unit});
   cart=cart.filter(item=>item.qty>0);
   drawCart();drawProducts();
 }
 function drawCart() {
   const expired = stale(), waiting=pending();
   $('cart').innerHTML=`
    <div class="cartTitle"><h2>${svg('bagline')}${quote?'取单 '+esc(quote.code):'本次选购'}</h2>
      ${cart.length?btn('clear',quote?'放弃取单':'清空','link'):''}</div>
    ${quote?`<small>顾客选购单已锁定，${new Date(quote.expires*1000).toLocaleTimeString('zh-CN',{hour12:false})} 到期。</small>`:''}
    <div class="basket">${cart.length?cart.map(i=>`
      <div class="cartRow">
       <div class="name"><b>${esc(i.name)}</b><small>${money(i.price)} / ${esc(i.unit)}</small></div>
       <strong>${money(i.qty*i.price)}</strong>
       <div class="stepper">${quote?'× '+i.qty:btn('less','−','',i.id,'aria-label="减少一件"')+'<b>'+i.qty+'</b>'+btn('add','+','',i.id,'aria-label="增加一件"')}</div>
       ${quote?'':btn('remove','移除','link',i.id)}
      </div>`).join(''):`<div class="empty">${svg('dog','art')}<h3>还没有商品</h3><p>点选商品，或输入顾客取单码</p></div>`}</div>
    ${expired?'<p class="warn">价格、库存或有效期发生变化，请重新选购或让顾客重新取码。</p>':''}
    <div class="sum"><span>应收 · ${count()} 件</span><strong>${money(total())}</strong></div>
    ${waiting?btn('pending','核实上一笔收银','primary'):btn('pay','现金结账　→','primary','',!cart.length||expired?'disabled':'')}`;
   $('jump').innerHTML=cart.length?btn('basket',svg('bagline')+'　'+count()+' 件　'+money(total())+'　查看清单 ↓','primary'):'';
 }
 function clearCart(){cart=[];quote=null}
 function pickup(){
   dialog('取顾客选购单',`<form id="pickup">
     ${input('code','取单码','','autofocus required maxlength="6" inputmode="numeric" pattern="[0-9]{6}" placeholder="输入顾客出示的六位数字" autocomplete="off"')}
     <small>${cart.length?'取单成功会替换当前清单。':''}取单后请核对价格，收好现金再确认。</small>
     ${submit('查找选购单')}
   </form>`);
 }
 async function getQuote(code){
   if(!/^\d{6}$/.test(code))throw Error('请输入六位取单码。');
   db=await request('desk');
   // Another sale can increase the stock revision without invalidating the
   // customer's quote. The server validates the product revision twice,
   // on quote lookup and again on sale. Keep the original quote unchanged.
   const q=await request('quote?code='+code);
   const next=q.items.map(row=>{
     const i=itemById(row.id);
     if(!i||!available(i)||row.version>i.version||row.price!==i.price||
      (i.kind==='goods'&&row.qty>i.stock)) throw Error('商品已变更，请让顾客重新选购。');
     return {...row,name:i.name,unit:i.unit};
   });
   if(!next.length||q.total!==next.reduce((sum,i)=>sum+i.qty*i.price,0))throw Error('取单金额不匹配。');
   cart=next;quote=q;close();render();
   $('cart').scrollIntoView({block:'nearest'});notice('已取单，请与顾客核对清单。');
 }
 // Save the exact payload before submitting. An interrupted request can be
 // repeated with the same identity, including after a reload of this tab.
 function pending() {
   try {return JSON.parse(sessionStorage.getItem(storageKey))||null}
   catch {return null}
 }
 function pay() {
   if(pending()) return retryDialog();
   if(!cart.length||stale()) throw Error('清单已过期，请重新选购。');
   const due=total();
   const quick=[...new Set([due,Math.ceil(due/1000)*1000,Math.ceil(due/5000)*5000,Math.ceil(due/10000)*10000])];
   dialog('现金结账',`<form id="cashForm">
     <div class="sum"><span>${count()} 件 · 应收</span><strong>${money(due)}</strong></div>
     ${input('cash','顾客递来（元）','','id="cash" autofocus required inputmode="decimal" maxlength="12" autocomplete="off" placeholder="输入实收现金"')}
     <div class="actions">${quick.map(n=>btn('tender',n===due?'刚好':money(n),'light',n)).join('')}</div>
     <div class="amount"><span>找零</span><strong id="change">—</strong></div>
     ${submit('核对清单　→')}
    </form>`);
 }
 function change() {
   const cash=cents($('cash').value), d=total();
   $('change').textContent=cash===null?'—':cash<d?'还差 '+money(d-cash):money(cash-d);
 }
 const lines = rows => rows.map(i=>`<div class="lineRow"><div>${esc(i.name)}<small>${money(i.price)} × ${esc(i.qty)}${esc(i.unit)}</small></div><b>${money(i.price*i.qty)}</b></div>`).join('');
 function amounts(due,cash) {
   return `<div class="amount"><span>应收</span><b>${money(due)}</b></div>
     <div class="amount"><span>实收</span><b>${money(cash)}</b></div>
     <div class="amount"><span>找零</span><strong>${money(cash-due)}</strong></div>`;
 }
 function review(value) {
   const cash=cents(value);
   if(cash===null||cash<total())throw Error('请检查现金是否足额，最多两位小数。');
   const requestId=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
   const items=cart.map(({id,qty,price,version})=>({id,qty,price,version}));
   draft={role:session.role,payload:{requestId,items,cash,code:quote?.code||''},rows:cart.slice()};
   dialog('最后核对',`<div class="slip">${lines(cart)}${amounts(total(),cash)}</div>
     <p>请确认已收到现金并核对找零。确认后记入当日销售并扣减库存。</p>
     <div class="actions end">${btn('pay','上一步')}${btn('confirmSale','确认已收款并记账','primary')}</div>`);
 }
 function retryDialog(){
   const entry=pending();
   if(!entry)throw Error('没有待核实的请求，请刷新查看最近订单。');
   const due=entry.payload.items.reduce((n,i)=>n+i.qty*i.price,0);
   const same=entry.role===session.role;
   dialog('核实上一笔收银',`<p class="warn">上一笔收银结果未知，请勿再次收钱。先核对订单，再按原请求重试。</p>
     <div class="slip">${lines(entry.rows)}${amounts(due,entry.payload.cash)}</div>
     <small>原请求号　${esc(entry.payload.requestId)}<br>刷新本页会保留待核实信息。请勿关闭此标签页。</small>
     <p>${same?'重试将沿用原编号。若此前未记账，本次会完成记账。':'请切换为原账号（'+esc(labels[entry.role])+'）重试。'}</p>
     <div class="actions end">${btn('inspect','先看订单')}${btn('discard','放弃跟踪','danger')}${same?btn('retry','按原编号重试','primary'):''}</div>`);
 }
 async function sale(retry){
   const entry=retry?pending():draft;
   if(!entry||entry.role!==session.role)throw Error('身份或交易已变更，请刷新。');
   if(!retry){
     if(pending())return retryDialog();
     if(stale())throw Error('清单过期，请重新选购。');
     try {sessionStorage.setItem(storageKey,JSON.stringify(entry))}
     catch {throw Error('此浏览器无法暂存交易编号，为避免重复记账，本次未提交。请允许站点存储。')}
   }
   let order;
   try {order=await request('sale',entry.payload)}
   catch(e){
     if(e.status===401||e.status===403)throw e;
     if(e.status===400||e.status===409){
       sessionStorage.removeItem(storageKey);
       close();render();throw Error(e.message+'。请刷新后检查清单。');
     }
     render();retryDialog();throw e;
   }
   sessionStorage.removeItem(storageKey);
   clearCart();draft=null;
   let offline=false;
   try{db=await request('desk')}catch{offline=true}
   render();receipt(order,true);
   if(offline)notice('本笔已记账。列表未刷新，请勿重复收款，请重新连接服务。',true);
 }
 function bills(){
   const s=db.summary;
   $('view').innerHTML=`<section>
     ${heading('订单与日结',esc(s.date)+'　·　按收银和冲销发生日期统计',refreshButton()+btn('summary','日结汇总','green'))}
     <div class="stats">
       <div><small>当日现金净入</small><strong>${money(s.cash)}</strong></div>
       <div><small>销售 · ${s.sales} 单</small><strong>${money(s.gross)}</strong></div>
       <div><small>冲销 · ${s.refunds} 单</small><strong>${money(s.returned)}</strong></div>
     </div>
     <div class="heading"><h2>最近订单</h2><small>最多显示最近 100 笔，点选看小票</small></div>
     <div class="table">${db.orders.map(o=>btn('receipt',`
       <span class="name"><b>${esc(o.id)}</b><small>${esc(o.created)} · ${labels[o.role]}</small></span>
       <span class="summaryName">${o.lines.map(i=>esc(i.name)+' × '+i.qty).join('、')}</span>
       <span class="state ${o.refunded?'off':''}">${o.refunded?'已冲销':'已结账'}</span>
       <b>${money(o.total)}　›</b>`,'order',o.id)).join('')||'<p class="center">还没有收银记录</p>'}</div></section>`;
 }
 function receipt(o, fresh=false){
   if(!o)throw Error('未找到该订单，请刷新重试。');
   dialog(fresh&&!o.refunded?'已记账':'订单详情',`
    <div class="paper">
      <h2>${esc(session.shop)}</h2>
      <small>现金小票　/　${o.refunded?'已冲销':'已结账'}</small>
      <p>${esc(o.created)}　${labels[o.role]}<br>单号　${esc(o.id)}</p>
      ${o.refunded?'<p class="warn">冲销于 '+esc(o.refundTime)+'</p>':''}
      <div class="slip">${lines(o.lines)}${amounts(o.total,o.cash)}</div>
      <p>谢谢光临，欢迎常来！</p>
    </div>
    <div class="actions end">
      ${admin()&&!o.refunded?btn('refund','整单冲销','danger',o.id):''}
      ${btn('print','打印小票')}${btn('close','完成','primary')}</div>`,'receipt');
 }
 function confirmRefund(id) {
   const o=orderById(id);
   if(!o||o.refunded)throw Error('请刷新查看订单状态。');
   dialog('确认整单冲销',`<small>${esc(o.id)}　${esc(o.created)}</small>
    <div class="slip">${lines(o.lines)}</div>
    <p class="warn">请核对已收回实物、已线下退还现金 ${money(o.total)}。确认后实物库存将加回，冲销额计入今天。</p>
    <div class="actions end">${btn('receipt','返回小票','light',id)}${btn('refundNow','已退现金，确认冲销','danger',id)}</div>`);
 }
 async function showSummary() {
   await refresh();
   const s=db.summary;
   dialog('交班核对',`<small>${esc(s.date)}　/　不含开班备用金</small>
     <div class="slip"><div class="amount"><span>销售 · ${s.sales} 单</span><b>${money(s.gross)}</b></div>
     <div class="amount"><span>冲销 · ${s.refunds} 单</span><b>${money(s.returned)}</b></div>
     <div class="amount"><span>现金净入</span><strong>${money(s.cash)}</strong></div></div>
     <h3>低库存 · 余量不超过 3</h3><p>${s.lowStock.map(i=>esc(i.name)+'（余 '+i.qty+'）').join('、')||'暂无'}${s.lowStock.length===20?' · 最多 20 项':''}</p>
     <label><span>日结汇总 · 不含订单号和客户信息</span><textarea id="summary" readonly rows="4">${esc(JSON.stringify(s))}</textarea></label>
     <p>导出包含金额和低库存商品名。演示时可复制到澄见助手的素材栏，输入“帮我做收银日结”。请勿外发真实经营数据。</p>
     ${btn('copy','复制日结汇总','primary')}`);
 }
 function editor(i){
   const fresh=!i;
   i=i||{kind:'goods',unit:'件',icon:'bag',active:true,stock:0,version:0,category};
   const categories=[...new Set(db.items.map(x=>x.category))];
   dialog(fresh?'新增商品或服务':'编辑商品或服务',`<form id="product" data-version="${i.version}">
    <div class="pair">
     <label><span>类型${fresh?'':' · 已锁定'}</span>
      <select id="kind" name="kind" ${fresh?'':'disabled'}><option value="goods">实物商品</option><option value="service" ${i.kind==='service'?'selected':''}>洗护等服务</option></select></label>
     ${input('id',fresh?'货号或条码':'货号 · 已锁定',i.id,'required pattern="[A-Za-z0-9_\\-]{1,32}" maxlength="32" placeholder="例如 P009" '+(fresh?'autofocus':'readonly'))}
    </div>
    ${input('name','显示名称',i.name,'required maxlength="32" placeholder="例如 小型犬洗护（5 kg 内）"')}
    <div class="pair">
     ${input('category','分类',i.category,'required maxlength="12" list="categories" placeholder="可输入新分类"')}
     ${input('unit','单位',i.unit,'required maxlength="6" placeholder="例如 袋、次"')}
     <datalist id="categories">${categories.map(c=>`<option value="${attr(c)}"></option>`).join('')}</datalist>
    </div>
    <div class="pair">
     ${input('price','单价（元）',i.price?(i.price/100).toFixed(2):'','required inputmode="decimal" placeholder="0.01 ~ 99999.99" maxlength="8"')}
     <label id="stockField" ${i.kind==='service'?'hidden':''}><span>库存总数</span><input name="stock" type="number" value="${i.stock??0}" min="0" max="999999" step="1" required ${i.kind==='service'?'disabled':''}></label>
    </div>
    <div class="picker">${Object.entries(icons).map(([k,label])=>`<label title="${label}"><input type="radio" aria-label="${label}" name="icon" value="${k}" ${i.icon===k?'checked':''}>${picture(k)}</label>`).join('')}</div>
    <label class="tick"><input type="checkbox" name="active" ${i.active?'checked':''}>上架，顾客与店员可见</label>
    <small>保存将更新商品版本，旧选购单需要重新确认。</small>
    ${submit('保存商品')}
   </form>`,'editor');
 }
 function settings(){
   $('view').innerHTML=`<div class="settings">
      ${heading('门店设置','只允许管理员修改')}
      <form id="settings" class="table">
      ${input('shop','店名',session.shop,'required maxlength="30"')}
      <small>顾客页、工作台和打印的小票会使用这个名字。</small>
      <h3>${session.cashier?'重设店员密码':'启用店员登录'}</h3>
      <small>店员可以收银、取单和查看日结。改价、冲销及账号设置仅管理员可操作。</small>
      ${input('cashierPassword','店员新密码','','type="password" minlength="8" maxlength="96" placeholder="留空表示不变" autocomplete="new-password"')}
      ${input('again','确认店员新密码','','type="password" minlength="8" maxlength="96" autocomplete="new-password"')}
      ${submit('保存设置')}
      </form></div>`;
 }
 async function formSubmit(form) {
   const x=Object.fromEntries(new FormData(form));
   switch(form.getAttribute('id')){
    case 'auth':
     if(session.setup && x.password!==x.again)throw Error('两次输入的密码不同。');
     session=session.setup?await request('setup',{shop:x.shop.trim(),password:x.password,sample:x.sample==='on'}):
       await request('login',{role:authRole,password:x.password});
     await enter(); break;
    case 'settings':{
     if(x.cashierPassword!==x.again)throw Error('两次输入的密码不同。');
     session=await request('settings',{shop:x.shop.trim(),...(x.cashierPassword?{cashierPassword:x.cashierPassword}:{})});
     render();notice('设置已保存。'); break;
    }
    case 'product':{
     const price=cents(x.price,9999999);
     if(!price)throw Error('单价应在 0.01 到 99999.99 元之间，最多两位小数。');
     const kind=$('kind').value;
     await request('item',{id:x.id.trim(),name:x.name.trim(),price,unit:x.unit.trim(),
       category:x.category.trim(),kind,icon:x.icon,stock:kind==='goods'?Number(x.stock):null,
       active:x.active==='on',version:Number(form.dataset.version)});
     close();category=query='';filter='all';await refresh();notice('商品已保存。');break;
    }
    case 'pickup': await getQuote(x.code);break;
    case 'cashForm': review(x.cash);break;
   }
 }
 function switchView(key) {
   if(!Object.hasOwn(menu,key)||(!admin()&&!['register','bills'].includes(key)))return;
   view=key;category=query='';filter='all';render();window.scrollTo(0,0);
 }
 async function action(what,id) {
   switch(what){
    case 'boot':await boot();break;
    case 'role':authRole=id;auth();break;
    case 'logout':
     if(cart.length&&!confirm('退出会清空本页未结账的选购清单，确认退出？'))return;
     session=await request('logout',{}); reset();authRole='admin';auth();break;
    case 'view':switchView(id);if(id==='bills'||id==='catalog')await refresh();break;
    case 'refresh':await refresh();notice('已刷新。');break;
    case 'category':category=id;catalog();break;
    case 'resetFilter':query=category='';filter='all';catalog();break;
    case 'add':add(id);break;
    case 'less':add(id,-1);break;
    case 'remove':add(id,-99);break;
    case 'clear':
     if(confirm(quote?'仅放弃本次取单，顾客取单码在过期前仍有效。确认放弃？':'确认清空未结账清单？')){
       clearCart();catalog();
     }
     break;
    case 'basket':$('cart').scrollIntoView({block:'start'});break;
    case 'quote':pickup();break;
    case 'pay':pay();break;
    case 'tender':$('cash').value=(Number(id)/100).toFixed(2);change();break;
    case 'confirmSale':await sale(false);break;
    case 'pending':retryDialog();break;
    case 'inspect':close();switchView('bills');await refresh();break;
    case 'retry':await sale(true);break;
    case 'discard':
     if(confirm('已检查订单记录、确认不需要继续重试？此操作只会移除本页待核实提示，不会撤销已成交订单。')){
       sessionStorage.removeItem(storageKey);clearCart();draft=null;close();await refresh();
     }break;
    case 'summary':await showSummary();break;
    case 'copy':{
     const box=$('summary');
     try{await navigator.clipboard.writeText(box.value);notice('已复制日结汇总。')}
     catch{box.focus();box.select();notice('已选中文本，请手动复制。');}
     break;
    }
    case 'receipt':receipt(orderById(id));break;
    case 'print':window.print();break;
    case 'refund':confirmRefund(id);break;
    case 'refundNow':await request('refund',{id});close();await refresh();notice('已整单冲销。');break;
    case 'edit':editor(itemById(id));break;
    case 'new':editor();break;
    case 'close':close();break;
   }
 }
 document.addEventListener('click',e=>{
   const b=e.target.closest('button[data-act]');
   if(b&&!b.disabled) run(()=>action(b.dataset.act,b.dataset.id));
 });
 document.addEventListener('submit',e=>{
   e.preventDefault();
   run(()=>formSubmit(e.target));
 });
 document.addEventListener('keydown',e=>{
   if(e.target.id==='search'&&e.key==='Enter'&&!e.isComposing){
     e.preventDefault();run(scan);
   }
 });
 document.addEventListener('input',e=>{
   if(e.target.id==='search'){query=e.target.value;drawProducts()}
   if(e.target.id==='cash')change();
 });
 document.addEventListener('change',e=>{
   if(e.target.id==='filter'){filter=e.target.value;drawProducts()}
   if(e.target.id==='kind'){
     const service=e.target.value==='service';
     $('stockField').hidden=service;
     $('stockField').querySelector('input').disabled=service;
     $('product').elements.unit.value=service?'次':'件';
   }
 });
 run(boot);
})();
