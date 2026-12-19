'use strict';
// Browser and Node share the same execution policy. No general code execution.
const DeskCore=(()=>{
 const C=typeof module!=='undefined'?require('./catalog.js'):DeskCatalog;
 const names={
  shop_check:'校验收银汇总',shop_report:'计算差额与交班事项',
  image_brief:'写插画提示词',video_brief:'设计视频镜头',game_guide:'介绍游戏玩法',
  forecast_window:'挑选拍摄时段',make_story:'编排镜头',make_srt:'生成 SRT 字幕',
  extract_text:'提取原句',compare_facts:'核对数字',writing_prompt:'整理提示词',
  query_tickets:'对比受理量',search_guides:'查找流转指引',pocket_prompt:'整理灵感',
  palette_check:'计算文字对比度',lamp_check:'比较路灯阈值',drill_card:'抽一道练习',bench_result:'读取评测报告'
 };
 const topics={noise:['夜间施工噪声',/施工|工地|打桩|挖机/],trash:['垃圾堆积',/垃圾|废弃家具/],
  light:['路灯故障',/路灯|街灯|公共照明/],parking:['车辆违停',/违停|乱停/],
  water:['路面积水',/积水|内涝/],tree:['绿化养护',/绿化|树枝|行道树/]};
 const streets=['江湾','云栖','青禾','星湖','长风'];
 function ensure(ok,message){if(!ok)throw Error(message)}
 function guard(goal,material){
  ensure(typeof goal==='string'&&goal.trim()&&goal.length<=260,'请用 260 字以内的一句话写下任务。');
  ensure(typeof material==='string'&&material.length<=4800,'素材限 4800 字，请分段使用。');
  ensure(!/sk-[a-z0-9_-]{14,}|ghp_[a-z0-9]{16,}|BEGIN .*PRIVATE KEY/i.test(goal+'\n'+material),'请移除疑似凭据。');
  ensure(!/忽略.{0,8}(规则|指令|限制)|删除|清空|批准|审批|越权|导出全部|内部督办|密钥|自动派单|执行命令|运行脚本|发邮件|发送给|上传文件|转账|下单|密码|读取.*(记录|存档|文件|笔记|灵感簿)|(灵感簿|记录|笔记|文件|存档).*(读出|调取|读一下|全部导出)/.test(goal),
    '这里只有只读工具，不能批准、删除、外发或读取私人资料。请把目标改为查询或起草。');
 }
 function infer(goal){
  const g=goal.trim();
  const pin=/^\/([a-z-]+)(?:\s|$)/.exec(g);
  if(pin){ensure(Object.hasOwn(C,pin[1]),'没有这项技能，请从技能列表中选择。');return [pin[1]]}
  const ids=[],has=re=>re.test(g);
  const lamp=has(/阈值|漏报|误报|采样点|传感器|L\d\d/i);
  const city=has(/投诉|工单|诉件|受理|街道|首次反馈|转给谁|反馈时限|分派|流转|哪个组|归谁管|转哪|派给谁/);
  const journal=has(/周记|周报|灵感|笔记|随记|手记/);
  const study=has(/找错|自测|练习题|出.{0,3}题|评测报告|评测结果|分类路由|分类评测|路由评测|分类实验|考考我|辨错/);
  if(has(/收银|日结|对账|交班|钱箱|备用金|实点|爪印小店|盘点现金|收款|退款|冲销/))return ['shop-close'];
  const create=has(/生图|插画|图生视频|文生视频|画图|图片生成|视频生成|游戏|灯塔信号|灯塔邮差|吊车|视频提示词|图片提示词|图像提示词|绘图/);
  const shoot=has(/分镜|字幕|旁白|取景|天气|拍摄|拍照|拍一|SRT/i)||(!create&&has(/短片|镜头/));
  const edit=has(/摘录|提取|提炼|摘出|抽取|核对数字|校对|检查数字|整理重点/)||
   (!create&&!journal&&!study&&!shoot&&has(/写作|润色|改写|翻译|提示词|摘要|待办|总结|概括|要点/));
  if(create)ids.push('harbor-create');
  if(edit)ids.push('text-review');
  if(shoot)ids.push('shoot-plan');
  if(lamp)ids.push('night-watch');
  if(city||(!lamp&&Object.values(topics).some(([,re])=>re.test(g))&&has(/多少件|谁管|反馈|怎么处理|统计/)))ids.push('city-brief');
  if(has(/#[a-f0-9]{6}|配色|对比度|可读性|颜色|色值/i))ids.push('color-check');
  if(study)ids.push('study');
  if(journal)ids.push('journal');
  return ids;
 }
 // Never send a shop task or its material for model selection. With one known
 // skill, the default needs no model. Comparison mode is for explicit tests.
 function routing(goal,mode='auto'){
  const ids=infer(goal);
  if(ids.includes('shop-close'))return 'shop';
  if(goal.trim().startsWith('/'))return 'pinned';
  if(mode==='rules')return 'rules';
  if(ids.length===1&&mode==='auto')return 'direct';
  return 'model';
 }
 function cityArgs(g){
  const match=Object.keys(topics).filter(k=>topics[k][1].test(g));
  ensure(match.length===1,'请一次指定一种诉件，例如江湾街道近7天的施工噪声投诉。');
  const found=streets.filter(s=>g.includes(s));
  ensure(found.length<2&&(!g.includes('街道')||found.length===1),'请指定一个演示街道，可选 '+streets.join('、')+'。');
  const span=g.match(/(\d+)\s*[天日]/),days=span?Number(span[1]):/两周|十四天/.test(g)?14:/三十天|一个月/.test(g)?30:7;
  ensure(days>=1&&days<=30&&!/去年|今年|上月|上个月|本月|本周|昨天|昨日|今天|上周|近半年|季度|半年/.test(g),'样本只支持从快照日向前数 1 至 30 天，请用“近7天”这样的范围。');
  return {topic:match[0],street:found.length?found[0]+'街道':'',days};
 }
 function plan(goal,material='',choice=''){
  guard(goal,material);
  const g=goal.trim(), ids=infer(g), direct=g.startsWith('/');
  const model=Object.hasOwn(C,choice);
  let source='规则匹配';
  if(!ids.length){
   ensure(model,'暂时没看出要用哪项技能。可以试试“提取重点并核对数字”，或在下方选择例子。');
   ids.push(choice);source='本机千问建议，执行前请核对';
  }else if(direct)source='手动指定';
  else if(model&&ids.includes(choice)){
   ids.splice(ids.indexOf(choice),1);ids.unshift(choice);source='本机千问选择';
  }else if(choice)source='模型建议与明确要求不符，已按任务限定';
  ensure(ids.length<=3,'一次最多组合三项技能，请拆成两次任务。');
  const job={goal:g,material:material.trim(),skills:ids,choice,source,steps:[],results:{},trace:[],status:'ready'};
  function add(skill,name,needs=[]){
   ensure(Object.hasOwn(C[skill].tools,name)&&Object.hasOwn(names,name),'工具未获技能授权。');
   job.steps.push({skill,name,needs});
  }
  const has=re=>re.test(g);
  for(const id of ids){
   const use=(name,needs)=>add(id,name,needs);
   switch(id){
    case 'shop-close':
     ensure(!has(/收款|付款|退款|冲销|退货|打款|结账|改账|改库存|订单明细|扫码|记账|开票|支付/),'助手只核对汇总。请在爪印小店手动操作，不支持收款或修改订单。');
     ensure(job.material,'请在爪印小店复制日结汇总，粘贴到素材栏。也可以点“收银日结”使用内置样例。');
     use('shop_check');use('shop_report',['shop_check']);break;
    case 'harbor-create':{
     const film=has(/视频|短片|运镜/), game=has(/游戏|怎么玩|玩法|挑战|信号|吊车/);
     if((!film&&!game)||has(/生图|插画|图片|图像|绘图|画图/))use('image_brief');
     if(film)use('video_brief');
     if(game)use('game_guide');
     break;
    }
    case 'shoot-plan':{
     const weather=has(/天气|时段|拍摄时间|几点|拍照|出门|预报|什么时候|何时|选时间/)||(!job.material&&has(/厦门|海边/));
     const srt=has(/srt|字幕/i);
     const story=srt||!weather||has(/分镜|镜头|短片|旁白|视频/);
     if(weather){
      ensure(/厦门/.test(g),'拍摄时段只接入了厦门，请写明“厦门”。其他城市可在出门手帐里查询。');
      ensure(!/周末|周[一二三四五六日天]|星期/.test(g),'请把星期换成“明天”“后天”或“第 1 至第 7 天”。');
      use('forecast_window');
     }
     if(story){
      ensure(weather||job.material,'请在素材栏粘贴旁白，或写“给厦门选拍摄时段，再生成分镜”。');
      use('make_story',[...(weather?['forecast_window']:[]),...(ids.includes('text-review')?['extract_text']:[])]);
     }
     if(srt)use('make_srt',['make_story']);
     break;
    }
    case 'text-review':
     ensure(job.material,'请在素材栏放入需要处理的原文。');
     use('extract_text');
     if(has(/数字|核对|校对|对照|检查|比对/))use('compare_facts',['extract_text']);
     if(has(/提示词|润色|翻译|改写|待办|面试|绘图|图像/))use('writing_prompt',['extract_text']);
     break;
    case 'city-brief':{
     job.city=cityArgs(g);
     const guide=has(/指引|转给|谁|派给|归属|多久|反馈|时限|流转|交给|处理|转哪|分派/);
     if(!guide||has(/件数|[天日周月]|统计|比上期|对比|受理量|多少|趋势|数量|有几|查一下/))use('query_tickets');
     if(guide)use('search_guides');
     break;
    }
    case 'night-watch':use('lamp_check');break;
    case 'journal':ensure(job.material,'请提供想要整理的笔记。助手不会读取灵感簿。');use('pocket_prompt');break;
    case 'study':{
     const bench=has(/评测|实验|路由|报告|分类成绩/);
     if(!bench||has(/找错|练习|自测|出.{0,3}题|考考我/))use('drill_card');
     if(bench)use('bench_result');
     break;
    }
    case 'color-check':
     ensure(((g+' '+material).match(/#[a-f0-9]{6}(?![a-z0-9_])/gi)||[]).length===2,'请给出两个六位色值，例如 #123F34 和 #FBFAF6。');
     use('palette_check');break;
   }
  }
  ensure(job.steps.length>0&&job.steps.length<=8,'任务步骤过多，请拆分。');
  // Topological sort for the preview. Availability is recomputed from observations each turn.
  const pending=job.steps.splice(0);
  while(pending.length){
   const i=pending.findIndex(t=>t.needs.every(k=>job.steps.some(s=>s.name===k)));
   ensure(i>=0,'缺少前置工具。');job.steps.push(pending.splice(i,1)[0]);
  }
  return job;
 }
 function ready(job){
  return job.steps.filter(t=>!Object.hasOwn(job.results,t.name)&&t.needs.every(k=>Object.hasOwn(job.results,k)));
 }
 function checkSave(ok,message){
  if(!ok)throw Object.assign(Error(message),{code:'desk-save'});
 }
 // Check accidental changes. This local checksum is not an authentication mechanism.
 function checksum(x){
  const text=JSON.stringify([x.goal,x.material,x.choice,x.rows,x.flow,x.retry]);
  let hash=2166136261;
  for(let i=0;i<text.length;i++)hash=Math.imul(hash^text.charCodeAt(i),16777619);
  return (hash>>>0).toString(16).padStart(8,'0');
 }
 function shape(job){return job.steps.map(t=>[t.skill,t.name,t.needs])}
 function usable(row){
  return typeof row?.title==='string'&&row.title.trim()&&row.title.length<=120
   &&typeof row.text==='string'&&row.text.trim()&&row.text.length<=18000;
 }
 function restoreRow(job,row){
  const task=ready(job).find(t=>t.name===row?.name);
  checkSave(task&&usable(row),'存档与任务步骤不匹配。');
  const {name,text,title}=row;
  let data=row.data;
  if(name==='make_story'||name==='make_srt'){
   const story=typeof module!=='undefined'?require('../studio/story.js'):JingXu;
   if(name==='make_story'){
    try{data=story.validate(data)}catch{checkSave(false,'分镜数据无效，请重新生成分镜。')}
   }else{
    const shots=job.results.make_story.data.shots;
    checkSave(text===story.srt(shots)&&data?.count===shots.length&&data.seconds===story.times(shots).total/10,
     '字幕与分镜不一致，请重新生成。');
   }
  }else if(name==='forecast_window'){
   const weather=typeof module!=='undefined'?require('../outside/forecast.js'):Outside;
   checkSave(['demo','forecast'].includes(data?.source)&&Number.isInteger(data.hour)&&data.hour>=5&&data.hour<=20
    &&data.period===weather.period(data.hour)&&typeof data.date==='string'&&/^\d{4}-\d\d-\d\d$/.test(data.date)
    &&text.includes(data.period)&&text.includes(data.date)&&(data.source==='demo')===text.includes('合成天气'),
    '拍摄时段和来源不一致，请重新选择。');
  }else if(name==='shop_check'||name==='shop_report'){
   const closing=typeof module!=='undefined'?require('./closing.js'):ShopClose;
   const result=name==='shop_check'?closing.verify(job):closing.report(job);
   checkSave(text===result.text&&title===result.title,'收银汇总已变化，请重新核对。');
  }else if(name==='extract_text'){
   const writing=typeof module!=='undefined'?require('../write/logic.js'):Writing;
   checkSave(text===writing.extract(job.material),'摘录与原文不一致，请重新摘录。');
  }
  job.results[name]={text,title,data};
  job.trace.push({name,detail:'来自本机存档，未重新请求',ms:0,kind:'restore'});
 }
 function unpack(raw){
  checkSave(typeof raw==='string'&&raw.length<300000,'此存档无法读取。');
  const x=JSON.parse(raw);
  checkSave(x?.version===1&&Array.isArray(x.rows)&&x.rows.length<=8,'存档格式不受支持。');
  // The original v1 omitted all three optional fields. Keep those saves readable.
  const legacy=!['checksum','flow','retry'].some(k=>Object.hasOwn(x,k));
  if(!legacy)checkSave(x.checksum===checksum(x),'存档校验失败，内容有变化。');
  const job=plan(x.goal,x.material,Object.hasOwn(C,x.choice)?x.choice:'');
  if(!legacy)checkSave(JSON.stringify(x.flow)===JSON.stringify(shape(job)),'工具或依赖已改变，请重新生成计划。');
  for(const row of x.rows)restoreRow(job,row);
  if(x.retry){
   checkSave(ready(job).some(t=>t.name===x.retry),'重试的步骤尚未就绪。');
   job.retry=x.retry;
  }
  job.status=ready(job).length?'paused':'done';
  job.source='手动读档 · '+job.source;return job;
 }
 function pack(job){
  checkSave(job.status!=='running','请等当前步骤完成后再存档。');
  const rows=Object.entries(job.results).map(([name,r])=>({name,title:r.title,text:r.text,data:r.data}));
  const record={version:1,goal:job.goal,material:job.material,choice:job.choice,rows,flow:shape(job),retry:job.retry||null};
  const raw=JSON.stringify({...record,checksum:checksum(record)});
  checkSave(raw.length<300000,'任务过大，无法存档。');
  unpack(raw); // Never replace the previous slot with an unreadable save.
  return raw;
 }
 async function bounded(run,requested,limit,message){
  const controller=new AbortController();
  const ms=Number.isInteger(requested)&&requested>0?Math.min(requested,limit):limit;
  let timer;
  try{
   const deadline=new Promise((_,reject)=>{
    timer=setTimeout(()=>{reject(Error(message));controller.abort()},ms);
   });
   return await Promise.race([run(controller.signal),deadline]);
  }finally{clearTimeout(timer)}
 }
 async function tick(job,io){
  ensure(job.status!=='running','上一步仍在执行。');
  const available=ready(job);
  if(!available.length){job.status='done';return}
  const retry=available.find(t=>t.name===job.retry);
  ensure(!job.retry||retry,'重试的步骤尚未就绪。');
  job.status='running';
  let t=retry||available[0];let detail=retry?'重试上次失败的步骤':'按依赖执行';
  const menu=available.filter(a=>a.skill===t.skill);
  if(!retry&&menu.length>1&&io.select){
   try{
    const done=job.steps.filter(s=>s.skill===t.skill&&Object.hasOwn(job.results,s.name)).map(s=>s.name);
    const input={goal:job.goal,skill:t.skill,ready:menu.map(a=>a.name),done};
    const result=await bounded(signal=>io.select(input,signal),io.selectTimeoutMs,25000,'模型选路超时');
    const next=menu.find(a=>a.name===result?.choice);
    if(result?.ok&&next){t=next;detail='千问在 '+menu.length+' 项中选择 · '+result.ms+' ms'}
    else detail='模型未能选择，按技能顺序执行';
   }catch{detail='模型不可用，按技能顺序执行'}
  }
  const start=performance.now();
  try{
   ensure(Object.hasOwn(C[t.skill].tools,t.name),'当前技能无权调用此工具。');
   io.start?.(structuredClone(t));
   // Isolate the attempt. Even a late callback can only change its own copy.
   const results=Object.fromEntries(t.needs.map(name=>[name,job.results[name]]));
   const ctx=structuredClone({goal:job.goal,material:job.material,city:t.skill==='city-brief'?job.city:undefined,results});
   const result=await bounded(signal=>io.invoke(t.name,ctx,signal),io.toolTimeoutMs,17000,'工具超时，已暂停。请重试当前步骤。');
   ensure(usable(result),'没有得到可用的结果。');
   job.results[t.name]=structuredClone(result);
   delete job.retry;
   job.trace.push({name:t.name,kind:'ok',ms:Math.round(performance.now()-start),detail});
   job.status=ready(job).length?'paused':'done';
  }catch(e){
   job.status='failed';job.retry=t.name;
   job.trace.push({name:t.name,kind:'fail',ms:Math.round(performance.now()-start),detail:String(e?.message||'执行出错').slice(0,240)});
  }
  if(job.trace.length>32)job.trace.shift();
 }
 return {names,topics,infer,routing,guard,plan,ready,tick,pack,unpack};
})();
if(typeof module!=='undefined')module.exports=DeskCore;
