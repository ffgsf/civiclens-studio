'use strict';
const Drill=(()=>{
 const cases=[
  {id:'walk',title:'傍晚的步道',tag:'单位',source:'雨停后，河堤步道重新开放。木牌上写着，从石桥到灯塔全程 800 米。沿途有两处长椅，慢慢走就能到。',a:'从石桥走到灯塔，一共要走 800 步。',b:'从石桥走到灯塔，全程有 800 米。',key:'b',quote:'从石桥到灯塔全程 800 米',why:'米是长度，步数还取决于步幅。即使两句都写了 800，含义也不同。',rule:'逐项抄出数字及其单位。没有换算依据就沿用原单位。'},
  {id:'film',title:'周末放映室',tag:'计划与事实',source:'周二，放映室公布了周末的选片。团队计划在周五前修好投影仪，具体放映时间等设备复测后再定。',a:'团队打算在周五前修好投影仪，放映时间待定。',b:'团队已在周五前修好投影仪，放映时间待定。',key:'a',quote:'团队计划在周五前修好投影仪',why:'计划说明目标。要写成已经完成，还需要维修记录或明确的完成说明。',rule:'把计划、进行中、已完成分开写。每件事保留原来的状态。'},
  {id:'cafe',title:'咖啡馆的新招牌',tag:'因果关系',source:'咖啡馆换了招牌，当周客流比上周多了 15%。同一周隔壁办了市集，店主没有记录每位客人从哪里来。',a:'这家店换招牌的当周，客流比上周多了 15%。',b:'这家店靠换招牌，让当周客流比上周多了 15%。',key:'a',quote:'同一周隔壁办了市集，店主没有记录每位客人从哪里来',why:'客流上升和换招牌同时出现。市集也可能产生影响，现有记录无法区分两者。',rule:'如果只知道两件事同时发生，写清先后或同期关系，避免推断原因。'},
  {id:'books',title:'书架上的投票',tag:'分母',source:'读书会有 50 位成员。周末共有 20 人回复投票，其中 15 人希望下次读短篇小说。其他人还没表态。',a:'读书会全体成员中，有 75% 想读短篇小说。',b:'读书会回复投票的人中，有 75% 想读短篇小说。',key:'b',quote:'共有 20 人回复投票，其中 15 人希望下次读短篇小说',why:'15 除以 20 得到 75%。全体 50 人里只已知 15 人支持，未回复者的偏好未知。',rule:'出现百分比时，同时列出分子、分母和统计对象。换一群人就重新计算。'},
  {id:'market',title:'集市收摊之前',tag:'必要条件',source:'海边集市的招募说明写着，报名后须收到确认邮件，才可进场摆摊。小满上午填完报名表，正在等回信。',a:'小满已经报名，还要收到确认邮件才能进场。',b:'小满已经报名，可以先入场摆摊再等确认邮件。',key:'a',quote:'须收到确认邮件，才可进场摆摊',why:'报名和进场许可是两件事。省掉了条件，读者可能白跑一趟。',rule:'逐条保留“只有”“才”“除非”等约束，并标出哪些条件还未满足。'},
  {id:'garden',title:'屋顶花园',tag:'范围',source:'志愿者只查看了东侧花架。抽查的 12 盆薄荷都长出新叶，西侧花架要等明天才能检查。',a:'屋顶花园的薄荷全部长出了新叶。',b:'东侧抽查的薄荷全部长出了新叶。',key:'b',quote:'志愿者只查看了东侧花架',why:'抽查支持的是样本结论。西侧尚未检查，把“东侧抽查的”删掉就扩大了结论。',rule:'标明观察地点、时间和抽样范围。样本之外的情况写成未知。'},
  {id:'time',title:'晚班渡轮',tag:'时间窗口',source:'码头公告说，本周一到周四，晚班渡轮于 19 时开航。周五至周日的末班仍为 20 时。',a:'周四与周五的末班渡轮均为 19 时。',b:'周四末班渡轮为 19 时，周五为 20 时。',key:'b',quote:'周五至周日的末班仍为 20 时',why:'周四是第一个时段的最后一天。周五已经落在下一个时段，不能沿用周四的班次。',rule:'先把生效和结束时间放入表格，再按日期匹配对应规则。'},
  {id:'lamp',title:'河边的路灯',tag:'计数口径',source:'巡检程序每分钟采集一次亮度。昨晚连续 6 个采样点低于阈值，记录中没有设备重启信息，也没有故障工单。',a:'昨晚连续有 6 个亮度读数低于阈值。',b:'昨晚这盏灯连续发生了 6 次独立故障。',key:'a',quote:'连续 6 个采样点低于阈值',why:'读数描述采样时刻。一次持续故障也会产生多个异常读数，需要先定义事件如何合并。',rule:'先说明每一行数据代表什么。把连续异常合成事件前，给出间隔规则和验证依据。'}
 ];
 const find=id=>cases.find(c=>c.id===id);
 const valid=x=>x==='a'||x==='b';
 function restore(raw){
  const state={at:cases[0].id,answers:{}};
  let data;
  try{data=JSON.parse(raw)}catch{return state}
  if(data?.schema!==1)return state;
  if(find(data.at))state.at=data.at;
  for(const c of cases){
   const v=data.answers?.[c.id];
   if(valid(v?.first)&&valid(v?.last))state.answers[c.id]={first:v.first,last:v.last};
  }
  return state;
 }
 function choose(state,id,pick){
  if(!find(id)||!valid(pick))throw new Error('无效题号或选项');
  state.at=id;
  state.answers[id]={first:state.answers[id]?.first||pick,last:pick};
 }
 function report(state){
  const done=cases.filter(c=>state.answers[c.id]);
  const missed=done.filter(c=>state.answers[c.id].last!==c.key);
  return {done:done.length,first:done.filter(c=>state.answers[c.id].first===c.key).length,
   missed:missed.map(c=>c.id),left:cases.filter(c=>!state.answers[c.id]).map(c=>c.id)};
 }
 function challenge(c){
  return '请根据原文写一句摘要，附上直接支持它的原句。'+c.rule+'\n\n原文\n'+c.source;
 }
 return {cases,find,restore,choose,report,challenge};
})();
if(typeof module!=='undefined')module.exports=Drill;
